import type { BlueprintInfo, GameData } from '../data/gameData';
import { buyPrice, hasQuote, sellPrice, type PriceCtx } from './pricing';
import { lvl, meets, SKILL } from './skills';
import type { OwnedBlueprint, Settings, Skills } from './types';

const SEC_RIG_MULT = { hs: 1.0, ls: 1.9, ns: 2.1 };
const ME_RIG = { none: 0, t1: 0.02, t2: 0.024 };
export const STRUCTURE = {
  npc: { mat: 0, time: 0, cost: 0 },
  raitaru: { mat: 0.01, time: 0.15, cost: 0.03 },
  azbel: { mat: 0.01, time: 0.2, cost: 0.04 },
  sotiyo: { mat: 0.01, time: 0.3, cost: 0.05 },
};
export const SCC_SURCHARGE = 0.04;

export interface FactoryCtx extends PriceCtx {
  settings: Settings;
  skills: Skills;
  /** Manufacturing system cost index (fraction), e.g. 0.035. */
  costIndex: number;
  owned: Map<number, OwnedBlueprint>; // keyed by blueprint type id (best ME copy/original)
}

export function materialMultiplier(settings: Settings, me: number): number {
  const f = settings.factory;
  return (1 - me / 100) * (1 - STRUCTURE[f.kind].mat) * (1 - ME_RIG[f.meRig] * SEC_RIG_MULT[f.space]);
}

/** Quantity of one material needed for `runs` (EVE rounding rules: at least 1 per run). */
export function materialQty(base: number, runs: number, mult: number): number {
  return Math.max(runs, Math.ceil(Math.round(base * runs * mult * 100) / 100));
}

export function slots(skills: Skills): number {
  return 1 + lvl(skills, SKILL.MASS_PRODUCTION) + lvl(skills, SKILL.ADVANCED_MASS_PRODUCTION);
}

export interface BuildEconomics {
  bp: BlueprintInfo;
  name: string;
  me: number;
  te: number;
  owned: OwnedBlueprint | null;
  canBuild: boolean; // have the skills
  missingSkills: [number, number][];
  /** Per single run */
  materials: { typeId: number; qty: number; unitCost: number; isMineral: boolean }[];
  materialCost: number; // valued at what you'd get selling them (opportunity cost) for minerals, market sell for others
  jobCost: number;
  revenue: number; // net of fees
  profit: number;
  marginPct: number;
  runSeconds: number;
  iskPerHour: number; // per slot
  /** Liquidity */
  dailyVolume: number | null;
  maxRunsForMarket: number | null;
  trendPct: number | null; // 7d avg vs 30d avg
  priced: boolean;
  bpoCost: number | null; // if you don't own it
}

export function evaluateBlueprint(data: GameData, bp: BlueprintInfo, ctx: FactoryCtx): BuildEconomics {
  const { settings, skills, prices } = ctx;
  const owned = ctx.owned.get(bp.bp) ?? null;
  const me = owned?.me ?? settings.defaultMe;
  const te = owned?.te ?? settings.defaultTe;
  const mult = materialMultiplier(settings, me);
  const mineralSet = new Set(data.minerals);

  let materialCost = 0, eiv = 0;
  const materials = bp.mats.map(([typeId, base]) => {
    const qty = materialQty(base, 1, mult);
    const isMineral = mineralSet.has(typeId);
    // Minerals you mined are worth what you could sell them for; other inputs must be bought.
    const unitCost = isMineral ? buyPrice(prices, typeId) * ctx.fees.keepInstant || sellPrice(prices, typeId) : sellPrice(prices, typeId);
    materialCost += qty * unitCost;
    eiv += base * (prices.adjusted[typeId] ?? sellPrice(prices, typeId));
    return { typeId, qty, unitCost, isMineral };
  });

  const st = STRUCTURE[settings.factory.kind];
  const costIndex = settings.factory.costIndexOverridePct != null ? settings.factory.costIndexOverridePct / 100 : ctx.costIndex;
  const jobCost = eiv * (costIndex * (1 - st.cost) + settings.factory.facilityTaxPct / 100 + SCC_SURCHARGE);

  const productPrice = settings.sellMode === 'instant' ? buyPrice(prices, bp.product) : sellPrice(prices, bp.product);
  const keep = settings.sellMode === 'instant' ? ctx.fees.keepInstant : ctx.fees.keepList;
  const revenue = productPrice * bp.qty * keep;
  const profit = revenue - materialCost - jobCost;

  const runSeconds = bp.time * (1 - te / 100) * (1 - 0.04 * lvl(skills, SKILL.INDUSTRY)) *
    (1 - 0.03 * lvl(skills, SKILL.ADVANCED_INDUSTRY)) * (1 - st.time);

  const h = prices.history[bp.product];
  const dailyVolume = h ? h.vol30 : null;
  const maxRunsForMarket = dailyVolume != null
    ? Math.floor((dailyVolume * settings.sellThroughDays * settings.marketSharePct) / 100 / bp.qty)
    : null;
  const trendPct = h && h.avg30 > 0 ? ((h.avg7 - h.avg30) / h.avg30) * 100 : null;

  const missingSkills = bp.skills.filter(([id, l]) => lvl(skills, id) < l);
  return {
    bp, name: data.types.get(bp.product)?.name ?? `#${bp.product}`, me, te, owned,
    canBuild: meets(skills, bp.skills), missingSkills,
    materials, materialCost, jobCost, revenue, profit,
    marginPct: materialCost + jobCost > 0 ? (profit / (materialCost + jobCost)) * 100 : 0,
    runSeconds, iskPerHour: runSeconds > 0 ? (profit / runSeconds) * 3600 : 0,
    dailyVolume, maxRunsForMarket, trendPct,
    // Require CCP to have recorded trades (adjusted price) unless you own the blueprint: filters out
    // items whose blueprints aren't obtainable, which otherwise show absurd margins.
    priced: hasQuote(prices, bp.product) && (Boolean(owned) || Object.keys(prices.adjusted).length === 0 || (prices.adjusted[bp.product] ?? 0) > 0) &&
      bp.mats.every(([id]) => hasQuote(prices, id) || prices.adjusted[id]),
    bpoCost: owned ? null : bp.bpoSeeded ? bp.bpoPrice : null,
  };
}

export interface CandidateFilter {
  mineralsOnly: boolean;
  ownedOnly: boolean;
  category: string | 'all';
  search: string;
}

/** All blueprints worth considering, best ISK/hour first. */
export function rankBuilds(data: GameData, ctx: FactoryCtx, filter: CandidateFilter): BuildEconomics[] {
  const q = filter.search.trim().toLowerCase();
  return data.blueprints
    .filter((bp) => (!filter.mineralsOnly || bp.mineralsOnly) &&
      (!filter.ownedOnly || ctx.owned.has(bp.bp)) &&
      (bp.bpoSeeded || ctx.owned.has(bp.bp)) &&
      (filter.category === 'all' || bp.cat === filter.category) &&
      (!q || (data.types.get(bp.product)?.name ?? '').toLowerCase().includes(q)))
    .map((bp) => evaluateBlueprint(data, bp, ctx))
    .filter((e) => e.priced)
    .sort((a, b) => b.iskPerHour - a.iskPerHour);
}

// ---------------------------------------------------------------- weekly volume & blueprint payback

/** Runs per week the market absorbs at your share of traded volume (a quarter of open buy orders if there's no history yet). */
export function weeklyRunCap(e: BuildEconomics, ctx: FactoryCtx): number {
  const weeklyUnits = e.dailyVolume != null ? e.dailyVolume * 7 : (ctx.prices.quotes[e.bp.product]?.buyVolume ?? 0) / 4;
  return Math.floor((weeklyUnits * ctx.settings.marketSharePct) / 100 / e.bp.qty);
}

/** Hours of factory time per week this build can usefully fill: capped by market volume and by your slots. */
export function weeklyBuildHours(e: BuildEconomics, ctx: FactoryCtx): number {
  return Math.min(slots(ctx.skills) * ctx.settings.mfgSlotHoursPerWeek, (weeklyRunCap(e, ctx) * e.runSeconds) / 3600);
}

/** Weekly charge for a blueprint you'd have to buy: its price spread over the payback window. */
export function bpoWeeklyCharge(e: BuildEconomics, settings: Settings): number {
  return e.bpoCost ? e.bpoCost / Math.max(1, settings.bpoPaybackWeeks) : 0;
}

/**
 * Weeks of building (at your market share, with every slot available) until a bought
 * blueprint has paid for itself. null if you own it or it isn't sold; Infinity if it never does.
 */
export function paybackWeeks(e: BuildEconomics, ctx: FactoryCtx): number | null {
  if (!e.bpoCost) return null;
  const weekly = weeklyBuildHours(e, ctx) * e.iskPerHour;
  return weekly > 0 ? e.bpoCost / weekly : Infinity;
}

// ---------------------------------------------------------------- pool allocation

export interface BuildLine {
  econ: BuildEconomics;
  runs: number;
  mineralsUsed: Record<number, number>;
  profit: number; // vs selling those minerals
  limitedBy: string;
}

export interface PoolPlan {
  lines: BuildLine[];
  leftover: Record<number, number>;
  addedProfit: number;
  /** Builds that would be profitable if you bought a small amount of one mineral. */
  unlocks: { econ: BuildEconomics; mineral: number; buyQty: number; buyCost: number; runs: number; profit: number }[];
}

/**
 * Greedy allocation of a mineral pool to the most profitable builds, respecting market
 * depth (share of daily volume) and production capacity. Profit is measured against the
 * alternative of selling the minerals, so anything here is extra ISK on top of reprocessing.
 */
export function planFromPool(
  data: GameData, pool: Record<number, number>, ranked: BuildEconomics[], ctx: FactoryCtx, maxLines = 8,
): PoolPlan {
  const left: Record<number, number> = { ...pool };
  const lines: BuildLine[] = [];
  const capacitySeconds = slots(ctx.skills) * ctx.settings.mfgSlotHoursPerWeek * 3600;
  let usedSeconds = 0;
  const mult = (e: BuildEconomics) => materialMultiplier(ctx.settings, e.me);

  const candidates = ranked
    .filter((e) => e.bp.mineralsOnly && e.canBuild && e.profit > 0 && e.maxRunsForMarket != null && e.maxRunsForMarket > 0)
    // value added per ISK of minerals consumed: best use of a limited pool
    .sort((a, b) => b.profit / Math.max(1, b.materialCost) - a.profit / Math.max(1, a.materialCost));

  for (const e of candidates) {
    if (lines.length >= maxLines) break;
    let runs = Infinity, limitedBy = 'minerals';
    for (const [id, base] of e.bp.mats) {
      const perRun = base * mult(e);
      const r = Math.floor((left[id] ?? 0) / Math.max(perRun, 1));
      if (r < runs) { runs = r; limitedBy = data.types.get(id)?.name ?? 'minerals'; }
    }
    if (e.maxRunsForMarket! < runs) { runs = e.maxRunsForMarket!; limitedBy = 'market volume'; }
    const timeLeft = capacitySeconds - usedSeconds;
    if (capacitySeconds > 0 && e.runSeconds * runs > timeLeft) { runs = Math.floor(timeLeft / e.runSeconds); limitedBy = 'factory time'; }
    if (!isFinite(runs) || runs <= 0) continue;
    // EVE rounds material quantities up per job; step down until the pool covers it.
    while (runs > 0 && e.bp.mats.some(([id, base]) => materialQty(base, runs, mult(e)) > (left[id] ?? 0))) runs--;
    if (runs <= 0) continue;
    const used: Record<number, number> = {};
    for (const [id, base] of e.bp.mats) {
      const q = materialQty(base, runs, mult(e));
      used[id] = q;
      left[id] = (left[id] ?? 0) - q;
    }
    if (e.profit * runs < 50_000) { // not worth a job slot — give the minerals back
      for (const [id, q] of Object.entries(used)) left[+id] += q;
      continue;
    }
    usedSeconds += e.runSeconds * runs;
    lines.push({ econ: e, runs, mineralsUsed: used, profit: e.profit * runs, limitedBy });
  }

  // "Buy a little to unlock": best builds blocked by a single short mineral
  const unlocks: PoolPlan['unlocks'] = [];
  for (const e of candidates.slice(0, 40)) {
    if (lines.some((l) => l.econ.bp.bp === e.bp.bp)) continue;
    const targetRuns = Math.min(e.maxRunsForMarket!, 10);
    if (targetRuns <= 0) continue;
    const short = e.bp.mats
      .map(([id, base]) => ({ id, need: materialQty(base, targetRuns, mult(e)) - (left[id] ?? 0) }))
      .filter((s) => s.need > 0);
    if (short.length !== 1) continue;
    const { id, need } = short[0];
    const buyCost = need * sellPrice(ctx.prices, id);
    const profit = e.profit * targetRuns - (buyCost - need * buyPrice(ctx.prices, id) * ctx.fees.keepInstant);
    if (profit > 0) unlocks.push({ econ: e, mineral: id, buyQty: need, buyCost, runs: targetRuns, profit });
  }
  unlocks.sort((a, b) => b.profit - a.profit);

  return { lines, leftover: left, addedProfit: lines.reduce((s, l) => s + l.profit, 0), unlocks: unlocks.slice(0, 5) };
}
