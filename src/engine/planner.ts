// Dynamic skill planner.
//
// Instead of a fixed checklist, every candidate step (next level of a relevant skill, or the
// full prerequisite chain to unlock a ship/module) is scored by re-running the app's own
// economic model with the hypothetical skills:
//
//   weeklyIsk(skills) = mining + manufacturing + planetary industry   (all net of fees)
//
//   gain   = weeklyIsk(skills + steps) − weeklyIsk(skills)
//   score  = gain per day of training
//
// Because it is recomputed every time your skills sync, a goal disappears the moment it's
// trained and the next-best step takes its place.

import type { GameData, MiningActivity, Req } from '../data/gameData';
import { plannerActivities, rankMiningOptions } from './activities';
import { fees } from './fees';
import { bpoWeeklyCharge, evaluateBlueprint, slots, weeklyBuildHours, type FactoryCtx } from './manufacturing';
import { minersFor, type FitYield } from './mining';
import { lvl, meets, missingSteps, MOON_PROCESSING, SKILL, trainingSeconds, withSteps } from './skills';
import type { Attributes, OwnedBlueprint, PriceBook, QueueEntry, Settings, Skills } from './types';

export interface WeeklyModel {
  fit: FitYield | null;
  bestOre: { name: string; activity: MiningActivity; iskPerM3: number; how: string; where: string } | null;
  mining: number;
  manufacturing: number;
  pi: number;
  total: number;
}

export interface PlannerInput {
  data: GameData;
  skills: Skills;
  attrs: Attributes;
  queue: QueueEntry[];
  settings: Settings;
  prices: PriceBook;
  owned: Map<number, OwnedBlueprint>;
  costIndex: number;
  /** Measured average weekly ISK per PI planet from your colonies (null if none). */
  piWeeklyPerPlanetMeasured: number | null;
  planetsActive: number;
  /** Mining hours per week measured from your ESI mining ledger (used when settings say so). */
  ledgerHoursPerWeek?: number | null;
}

/** Hours a week the planner assumes you mine. */
export function miningHours(inp: Pick<PlannerInput, 'settings' | 'ledgerHoursPerWeek'>): number {
  const { settings } = inp;
  return settings.miningHoursSource === 'ledger' && inp.ledgerHoursPerWeek != null ? inp.ledgerHoursPerWeek : settings.miningHoursPerWeek;
}

const OPTIONAL_MOD = /^ORE |Abyssal|Civilian|Syndicate|'Crop'|'Plow'/;
const CCU_FACTOR = [0.2, 0.35, 0.5, 0.7, 0.9, 1.0];

let buildSkillCache: { data: GameData; ids: number[] } | null = null;
/** Skills required by any minerals-only blueprint (only these can change the manufacturing term). */
function buildSkillIds(data: GameData): number[] {
  if (buildSkillCache?.data !== data) {
    const s = new Set<number>();
    data.blueprints.forEach((b) => b.mineralsOnly && b.skills.forEach(([id]) => s.add(id)));
    buildSkillCache = { data, ids: [...s].sort((a, b) => a - b) };
  }
  return buildSkillCache.ids;
}

export function weeklyModel(inp: PlannerInput, skills: Skills, mfgCache?: Map<string, number>): WeeklyModel {
  const { data, settings, prices } = inp;
  const f = fees(settings, skills);
  const ctx = { prices, fees: f };

  // --- Mining: best (ship × ore/ice/gas) you can do within your risk tolerance
  const top = rankMiningOptions(data, skills, settings, ctx, { activities: plannerActivities(settings) })
    .find((o) => o.withinRisk && o.iskPerHour > 0);
  const fit = top?.fit ?? null;
  const bestOre: WeeklyModel['bestOre'] = top
    ? { name: top.ore.name, activity: top.activity, iskPerM3: top.iskPerM3, how: top.how, where: top.zone.where }
    : null;
  const mining = top ? top.iskPerHour * miningHours(inp) : 0;

  // --- Manufacturing: your slots × hours × average of your top 3 builds' ISK/hour
  let manufacturing = 0;
  if (settings.mfgSlotHoursPerWeek > 0) {
    const key = [SKILL.INDUSTRY, SKILL.ADVANCED_INDUSTRY, SKILL.MASS_PRODUCTION, SKILL.ADVANCED_MASS_PRODUCTION, SKILL.ACCOUNTING, SKILL.BROKER_RELATIONS]
      .map((s) => lvl(skills, s)).join(',') + '|' + buildSkillIds(data).map((id) => lvl(skills, id)).join('');
    let perHour = mfgCache?.get(key);
    if (perHour == null) {
      // Fill one week of factory time with the best builds, each capped by what the market
      // can absorb (your share of weekly volume; outstanding buy orders if no history yet).
      const fctx: FactoryCtx = { prices, fees: f, settings, skills, costIndex: inp.costIndex, owned: inp.owned };
      const ranked = data.blueprints
        .filter((b) => b.mineralsOnly && (b.bpoSeeded || inp.owned.has(b.bp)) && meets(skills, b.skills))
        .map((b) => evaluateBlueprint(data, b, fctx))
        .filter((e) => e.priced && e.profit > 0)
        .sort((a, b) => b.iskPerHour - a.iskPerHour);
      // Blueprints you'd have to buy carry their price spread over the payback window,
      // so a 600M BPO only counts if it still earns after paying for itself.
      const capacityHours = slots(skills) * settings.mfgSlotHoursPerWeek;
      const candidates = ranked.slice(0, 40)
        .map((e) => {
          const hours = weeklyBuildHours(e, fctx);
          const charge = bpoWeeklyCharge(e, settings);
          return { e, hours, charge, netPerHour: hours > 0 ? e.iskPerHour - charge / hours : 0 };
        })
        .filter((c) => c.hours > 0 && c.netPerHour > 0)
        .sort((a, b) => b.netPerHour - a.netPerHour);
      let hoursLeft = capacityHours, profit = 0;
      for (const c of candidates) {
        if (hoursLeft <= 0) break;
        const hours = Math.min(hoursLeft, c.hours);
        const net = hours * c.e.iskPerHour - c.charge;
        if (net <= 0) continue;
        profit += net;
        hoursLeft -= hours;
      }
      // stored per slot-hour so the cache key doesn't depend on the slot count
      perHour = capacityHours > 0 ? profit / capacityHours : 0;
      mfgCache?.set(key, perHour);
    }
    manufacturing = perHour * slots(skills) * settings.mfgSlotHoursPerWeek;
  }

  // --- Planetary industry: planets you can run × value per planet (scaled by Command Center Upgrades)
  let pi = 0;
  const perPlanetNow = settings.piWeeklyIskPerPlanet ?? inp.piWeeklyPerPlanetMeasured;
  if (perPlanetNow && perPlanetNow > 0) {
    const nowCcu = lvl(inp.skills, SKILL.COMMAND_CENTER_UPGRADES);
    const ccu = lvl(skills, SKILL.COMMAND_CENTER_UPGRADES);
    const perPlanet = (perPlanetNow / CCU_FACTOR[nowCcu]) * CCU_FACTOR[ccu];
    const planets = 1 + lvl(skills, SKILL.INTERPLANETARY_CONSOLIDATION);
    pi = perPlanet * planets;
  }

  return { fit, bestOre, mining, manufacturing, pi, total: mining + manufacturing + pi };
}

export interface PlanStep {
  id: string;
  title: string;
  kind: 'level' | 'unlock';
  steps: Req[];
  trainSeconds: number;
  weeklyGain: number;
  gainPerDay: number; // weekly gain per day of training
  inQueue: boolean;
  breakdown: { mining: number; manufacturing: number; pi: number };
  note?: string;
}

// Skills that can affect the economic model
const RELEVANT = [
  SKILL.MINING, SKILL.ASTROGEOLOGY, SKILL.MINING_UPGRADES, SKILL.MINING_FRIGATE, SKILL.MINING_DESTROYER,
  SKILL.EXPEDITION_FRIGATES, SKILL.MINING_BARGE, SKILL.EXHUMERS, SKILL.REPROCESSING, SKILL.REPROCESSING_EFFICIENCY,
  60377, 60378, 60379, 60380, SKILL.ICE_HARVESTING, SKILL.ICE_PROCESSING, SKILL.GAS_CLOUD_HARVESTING, ...MOON_PROCESSING,
  SKILL.INDUSTRY, SKILL.ADVANCED_INDUSTRY, SKILL.MASS_PRODUCTION, SKILL.ADVANCED_MASS_PRODUCTION,
  SKILL.ACCOUNTING, SKILL.BROKER_RELATIONS, SKILL.COMMAND_CENTER_UPGRADES, SKILL.INTERPLANETARY_CONSOLIDATION,
];

export interface PlanResult {
  now: WeeklyModel;
  steps: PlanStep[];
  unlocked: { hulls: string[]; miners: string[] };
}

export function plan(inp: PlannerInput): PlanResult {
  const { data, skills } = inp;
  const cache = new Map<string, number>();
  const now = weeklyModel(inp, skills, cache);
  const candidates = new Map<string, { title: string; kind: PlanStep['kind']; reqs: Req[]; note?: string }>();

  for (const id of RELEVANT) {
    const l = lvl(skills, id);
    if (l >= 5 || !data.skills.has(id)) continue;
    candidates.set(`lvl-${id}`, { title: `${data.skills.get(id)!.name} → ${['I', 'II', 'III', 'IV', 'V'][l]}`, kind: 'level', reqs: [[id, l + 1]] });
  }
  for (const hull of data.hulls) {
    if (meets(skills, hull.req) || hull.name.includes('Consortium')) continue;
    const miner = (['ore', 'ice', 'gas'] as const).flatMap((a) => minersFor(data, hull, a)).filter((m) => !OPTIONAL_MOD.test(m.name))
      .sort((a, b) => a.req.reduce((s, r) => s + r[1], 0) - b.req.reduce((s, r) => s + r[1], 0))[0];
    candidates.set(`hull-${hull.id}`, {
      title: `Fly the ${hull.name} (${hull.group})`, kind: 'unlock',
      reqs: [...hull.req, ...(miner?.req ?? [])],
      note: miner ? `with ${miner.name}` : undefined,
    });
  }
  for (const m of data.modules) {
    if (meets(skills, m.req) || OPTIONAL_MOD.test(m.name) || /'|Elara|Filmir|Gallente|Single Diode|Particle|EP-S|Frigoris/.test(m.name)) continue;
    if (m.kind === 'miner' && m.deepCore) continue;
    candidates.set(`mod-${m.id}`, { title: `Use ${m.name}`, kind: 'unlock', reqs: m.req });
  }

  const queued = new Set(inp.queue.map((q) => `${q.skillId}:${q.level}`));
  const steps: PlanStep[] = [];
  for (const [id, c] of candidates) {
    const s = missingSteps(data, skills, c.reqs);
    if (s.length === 0) continue;
    const after = weeklyModel(inp, withSteps(skills, s), cache);
    const gain = after.total - now.total;
    const secs = trainingSeconds(data, skills, inp.attrs, s, inp.settings.alphaClone);
    steps.push({
      id, title: c.title, kind: c.kind, steps: s, trainSeconds: secs, weeklyGain: gain,
      gainPerDay: secs > 0 ? gain / (secs / 86400) : gain,
      inQueue: s.every(([sid, l]) => queued.has(`${sid}:${l}`)),
      breakdown: { mining: after.mining - now.mining, manufacturing: after.manufacturing - now.manufacturing, pi: after.pi - now.pi },
      note: c.note,
    });
  }
  // Merge candidates that need exactly the same training (e.g. "Mining IV" also unlocks Miner II
  // and Strip Miner I; "Mining Barge I" unlocks Procurer, Retriever and Covetor).
  const merged = new Map<string, PlanStep>();
  for (const s of steps) {
    const sig = s.steps.map((x) => x.join(':')).join(',');
    const prev = merged.get(sig);
    if (!prev) { merged.set(sig, { ...s }); continue; }
    const unlockName = s.title.replace(/^Fly the |^Use /, '').replace(/ \(.*\)$/, '');
    if (s.kind === 'unlock') prev.note = prev.note && !prev.note.startsWith('with ') ? `${prev.note}, ${unlockName}` : `unlocks ${unlockName}`;
    if (s.weeklyGain > prev.weeklyGain) Object.assign(prev, { weeklyGain: s.weeklyGain, gainPerDay: s.gainPerDay, breakdown: s.breakdown });
  }
  const useful = [...merged.values()].filter((s) => s.weeklyGain > 1000).sort((a, b) => b.gainPerDay - a.gainPerDay);

  return {
    now,
    steps: useful,
    unlocked: {
      hulls: data.hulls.filter((h) => meets(skills, h.req)).map((h) => h.name),
      miners: data.modules.filter((m) => m.kind === 'miner' && meets(skills, m.req) && !OPTIONAL_MOD.test(m.name)).map((m) => m.name),
    },
  };
}
