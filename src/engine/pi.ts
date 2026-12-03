import type { GameData } from '../data/gameData';
import { buyPrice, sellPrice, type PriceCtx } from './pricing';
import { lvl, SKILL } from './skills';
import type { Planet, Skills } from './types';

export interface ExtractorStatus {
  planet: Planet;
  productTypeId: number;
  perHour: number;
  expiresAt: number | null;
  installedAt: number | null;
  state: 'running' | 'soon' | 'expired' | 'idle';
}

export interface PlanetReport {
  planet: Planet;
  extractors: ExtractorStatus[];
  factories: { schematicId: number; count: number; outputTypeId: number; perHour: number }[];
  finalOutputs: { typeId: number; perHour: number; dailyValue: number }[];
  dailyValue: number;
  underfed: { typeId: number; supply: number; demand: number }[];
}

export function analyzePlanet(data: GameData, planet: Planet, now: number, ctx: PriceCtx, priceSide: 'buy' | 'sell'): PlanetReport {
  const extractors: ExtractorStatus[] = [];
  const supply = new Map<number, number>();
  const demand = new Map<number, number>();
  const produced = new Map<number, number>();
  const factoryCounts = new Map<number, number>();

  for (const pin of planet.pins) {
    if (pin.extractor && pin.extractor.productTypeId) {
      const ex = pin.extractor;
      const perHour = ex.cycleTime > 0 ? (ex.qtyPerCycle * 3600) / ex.cycleTime : 0;
      const expiresAt = ex.expiryTime ? Date.parse(ex.expiryTime) : null;
      const state: ExtractorStatus['state'] = !expiresAt ? 'idle' : expiresAt <= now ? 'expired' : expiresAt - now < 4 * 3600e3 ? 'soon' : 'running';
      if (state === 'running' || state === 'soon') supply.set(ex.productTypeId, (supply.get(ex.productTypeId) ?? 0) + perHour);
      extractors.push({ planet, productTypeId: ex.productTypeId, perHour, expiresAt, installedAt: ex.installTime ? Date.parse(ex.installTime) : null, state });
    }
    if (pin.schematicId) factoryCounts.set(pin.schematicId, (factoryCounts.get(pin.schematicId) ?? 0) + 1);
  }

  const factories: PlanetReport['factories'] = [];
  for (const [sid, count] of factoryCounts) {
    const s = data.pi.schematics.get(sid);
    if (!s) continue;
    const cyclesPerHour = 3600 / s.cycle;
    const perHour = s.out[1] * cyclesPerHour * count;
    produced.set(s.out[0], (produced.get(s.out[0]) ?? 0) + perHour);
    for (const [inId, q] of s.in) demand.set(inId, (demand.get(inId) ?? 0) + q * cyclesPerHour * count);
    factories.push({ schematicId: sid, count, outputTypeId: s.out[0], perHour });
  }

  // Throttle factory output by available input: P1 factories can't make more than P0 supply allows.
  const fedRatio = (typeId: number): number => {
    const sid = data.pi.schematicByOutput.get(typeId);
    const s = sid != null ? data.pi.schematics.get(sid) : undefined;
    if (!s) return 1;
    let r = 1;
    for (const [inId] of s.in) {
      const need = demand.get(inId) ?? 0;
      const have = (supply.get(inId) ?? 0) + (produced.get(inId) ?? 0) * fedRatio(inId);
      if (need > 0 && (data.pi.tier.get(inId) === 0 || produced.has(inId))) r = Math.min(r, have / need);
    }
    return Math.min(1, r);
  };

  const finalOutputs: PlanetReport['finalOutputs'] = [];
  const unit = (id: number) => (priceSide === 'buy' ? buyPrice(ctx.prices, id) : sellPrice(ctx.prices, id));
  for (const [typeId, perHourRaw] of produced) {
    const consumedLocally = demand.get(typeId) ?? 0;
    const perHour = Math.max(0, perHourRaw * fedRatio(typeId) - consumedLocally);
    if (perHour <= 0) continue;
    finalOutputs.push({ typeId, perHour, dailyValue: perHour * 24 * unit(typeId) });
  }
  // Raw P0 exported without processing on this planet
  for (const [typeId, perHour] of supply) {
    const left = perHour - (demand.get(typeId) ?? 0);
    if (left > perHour * 0.05) finalOutputs.push({ typeId, perHour: left, dailyValue: left * 24 * unit(typeId) });
  }

  const underfed = [...demand.entries()]
    .filter(([id]) => data.pi.tier.get(id) === 0)
    .map(([typeId, d]) => ({ typeId, supply: supply.get(typeId) ?? 0, demand: d }))
    .filter((u) => u.supply < u.demand * 0.95);

  return {
    planet, extractors, factories, finalOutputs, underfed,
    dailyValue: finalOutputs.reduce((s, o) => s + o.dailyValue, 0),
  };
}

export function maxPlanets(skills: Skills) {
  return 1 + lvl(skills, SKILL.INTERPLANETARY_CONSOLIDATION);
}

export interface SchematicMargin {
  schematicId: number;
  name: string;
  tier: number;
  outputTypeId: number;
  /** ISK per hour of one factory, buying inputs at sell price and selling output at buy price */
  iskPerHourBuyInputs: number;
  /** Value added per hour vs selling the inputs instead (if you produce the inputs yourself) */
  valueAddedPerHour: number;
}

export function schematicMargins(data: GameData, ctx: PriceCtx): SchematicMargin[] {
  const out: SchematicMargin[] = [];
  for (const [sid, s] of data.pi.schematics) {
    const tier = data.pi.tier.get(s.out[0]);
    if (tier == null || tier < 1) continue;
    const cph = 3600 / s.cycle;
    const outVal = s.out[1] * buyPrice(ctx.prices, s.out[0]) * ctx.fees.keepInstant;
    const inBuy = s.in.reduce((a, [id, q]) => a + q * sellPrice(ctx.prices, id), 0);
    const inSell = s.in.reduce((a, [id, q]) => a + q * buyPrice(ctx.prices, id) * ctx.fees.keepInstant, 0);
    if (!outVal) continue;
    out.push({
      schematicId: sid, name: s.name, tier, outputTypeId: s.out[0],
      iskPerHourBuyInputs: (outVal - inBuy) * cph,
      valueAddedPerHour: (outVal - inSell) * cph,
    });
  }
  return out.sort((a, b) => b.valueAddedPerHour - a.valueAddedPerHour);
}

/** P0 resources required for a product, and which planet types supply each. */
export function chainFor(data: GameData, productTypeId: number): { p0: number[]; planetTypes: Record<number, string[]> } {
  const p0 = new Set<number>();
  const walk = (id: number, depth: number) => {
    if (depth > 6) return;
    if (data.pi.tier.get(id) === 0) { p0.add(id); return; }
    const sid = data.pi.schematicByOutput.get(id);
    const s = sid != null ? data.pi.schematics.get(sid) : undefined;
    s?.in.forEach(([inId]) => walk(inId, depth + 1));
  };
  walk(productTypeId, 0);
  const planetTypes: Record<number, string[]> = {};
  for (const id of p0) {
    planetTypes[id] = Object.entries(data.pi.planetResources).filter(([, ids]) => ids.includes(id)).map(([k]) => k);
  }
  return { p0: [...p0], planetTypes };
}
