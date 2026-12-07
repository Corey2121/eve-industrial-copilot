import type { GameData, HullInfo, MiningActivity, ModuleInfo } from '../data/gameData';
import { lvl, meets, SKILL } from './skills';
import type { Settings, Skills } from './types';

export type Miner = Extract<ModuleInfo, { kind: 'miner' }>;
export type Upgrade = Extract<ModuleInfo, { kind: 'upgrade' }>;

/** Moon ore is mined with ordinary ore lasers / strip miners. */
export const moduleActivity = (a: MiningActivity): Miner['activity'] => (a === 'moon' ? 'ore' : a);

export const ACTIVITY_LABEL: Record<MiningActivity, string> = { ore: 'Asteroid ore', moon: 'Moon ore', ice: 'Ice', gas: 'Gas' };

export interface FitYield {
  activity: Miner['activity'];
  hull: HullInfo;
  miner: Miner;
  minerCount: number;
  upgrade: Upgrade | null;
  upgradeCount: number;
  m3PerCycle: number; // all modules, one cycle
  cycleSec: number;
  m3PerHour: number;
  holdM3: number;
  fillMinutes: number;
  effectiveM3PerHour: number; // after hauling/docking overhead
  canFly: boolean;
  canFit: boolean;
}

const pctLvl = (pct: number | undefined, level: number) => 1 + ((pct ?? 0) / 100) * level;

/** Hull bonus multiplier to the amount each module mines, from SDE dogma attributes + your skills. */
function hullYieldMultiplier(h: HullInfo, skills: Skills, activity: Miner['activity']): number {
  const b = h.bonuses;
  if (activity === 'ice') return 1;
  if (activity === 'gas') return 1 + (b.roleGasYieldPct ?? 0) / 100;
  let role = 1;
  if (b.roleOreYieldPct) role = 1 + b.roleOreYieldPct / 100;
  else if (b.roleOreYieldPctDestroyer) role = 1 + b.roleOreYieldPctDestroyer / 100;
  else if (b.miningAmountMultiplier) role = b.miningAmountMultiplier;
  return role *
    pctLvl(b.miningFrigateYieldPct, lvl(skills, SKILL.MINING_FRIGATE)) *
    pctLvl(b.expeditionFrigateYieldPct, lvl(skills, SKILL.EXPEDITION_FRIGATES)) *
    pctLvl(b.bargeYieldPct, lvl(skills, SKILL.MINING_BARGE)) *
    pctLvl(b.exhumerYieldPct, lvl(skills, SKILL.EXHUMERS)) *
    pctLvl(b.oreDestroyerYieldPct, lvl(skills, SKILL.MINING_DESTROYER));
}

function hullDurationMultiplier(h: HullInfo, skills: Skills, activity: Miner['activity']): number {
  const b = h.bonuses;
  const L = {
    frig: lvl(skills, SKILL.MINING_FRIGATE), exp: lvl(skills, SKILL.EXPEDITION_FRIGATES),
    barge: lvl(skills, SKILL.MINING_BARGE), exh: lvl(skills, SKILL.EXHUMERS), dst: lvl(skills, SKILL.MINING_DESTROYER),
  };
  if (activity === 'ice') {
    return pctLvl(b.roleIceDurationPct, 1) * pctLvl(b.miningFrigateIceDurationPct, L.frig) *
      pctLvl(b.expeditionFrigateIceDurationPct, L.exp) * pctLvl(b.bargeIceDurationPct, L.barge) *
      pctLvl(b.exhumerIceDurationPct, L.exh);
  }
  if (activity === 'gas') {
    return pctLvl(b.roleGasDurationPct, 1) * pctLvl(b.roleGasDurationPctDestroyer, 1) *
      pctLvl(b.miningFrigateGasDurationPct, L.frig) * pctLvl(b.bargeGasDurationPct, L.barge) *
      pctLvl(b.exhumerGasDurationPct, L.exh);
  }
  return pctLvl(b.roleOreDurationPct, 1) * pctLvl(b.exhumerDurationPct, L.exh) * pctLvl(b.oreDestroyerDurationPct, L.dst);
}

function holdMultiplier(h: HullInfo, skills: Skills): number {
  const b = h.bonuses;
  return pctLvl(b.bargeHoldPct, lvl(skills, SKILL.MINING_BARGE)) * pctLvl(b.exhumerHoldPct, lvl(skills, SKILL.EXHUMERS));
}

/** Modules of the given activity this hull can fit (SDE fitting restrictions, simplified). */
export function minersFor(data: GameData, hull: HullInfo, activity: MiningActivity = 'ore'): Miner[] {
  const act = moduleActivity(activity);
  return data.modules.filter((m): m is Miner => {
    if (m.kind !== 'miner' || m.activity !== act || m.strip !== hull.usesStrip || m.deepCore) return false;
    // Ice mining lasers only fit expedition frigates (Endurance)
    if (act === 'ice' && !m.strip) return hull.group === 'Expedition Frigate';
    return true;
  });
}

export function upgrades(data: GameData, activity: MiningActivity = 'ore'): Upgrade[] {
  const act = moduleActivity(activity);
  return data.modules.filter((m): m is Upgrade => m.kind === 'upgrade' && m.activity === act);
}

/** Better upgrade first: more yield for ore, more (negative) cycle reduction for ice. */
const upgradeStrength = (u: Upgrade) => Math.abs(u.bonusPct);

function moduleCount(hull: HullInfo, activity: Miner['activity'], skills: Skills): number {
  if (activity === 'gas') {
    // Gas Cloud Harvesting allows one harvester per level; frigates use their two/three utility highs.
    return Math.max(1, Math.min(hull.usesStrip ? hull.hiSlots : Math.max(hull.turrets, 1), Math.max(1, lvl(skills, SKILL.GAS_CLOUD_HARVESTING))));
  }
  return Math.max(1, hull.turrets);
}

export function computeFit(
  hull: HullInfo, miner: Miner, upgrade: Upgrade | null, upgradeCount: number,
  skills: Skills, tripOverheadMin: number,
): FitYield {
  const activity = miner.activity;
  const minerCount = moduleCount(hull, activity, skills);
  const usable = upgrade && upgrade.activity === activity ? upgrade : null;
  const nUp = usable ? Math.min(upgradeCount, hull.lowSlots) : 0;
  let amountMult = hullYieldMultiplier(hull, skills, activity);
  let durMult = hullDurationMultiplier(hull, skills, activity);
  if (activity === 'ore') {
    amountMult *= (1 + 0.05 * lvl(skills, SKILL.MINING)) * (1 + 0.05 * lvl(skills, SKILL.ASTROGEOLOGY));
    if (usable) amountMult *= Math.pow(1 + usable.bonusPct / 100, nUp);
  } else if (activity === 'ice') {
    durMult *= 1 - 0.05 * lvl(skills, SKILL.ICE_HARVESTING);
    if (usable) durMult *= Math.pow(1 + usable.bonusPct / 100, nUp);
  }
  const perModule = miner.amount * amountMult;
  const cycleSec = (miner.durationMs / 1000) * durMult;
  const m3PerCycle = perModule * minerCount;
  const m3PerHour = (m3PerCycle / cycleSec) * 3600;
  const holdM3 = hull.hold * holdMultiplier(hull, skills);
  const fillMinutes = holdM3 / (m3PerHour / 60);
  const effectiveM3PerHour = m3PerHour * (fillMinutes / (fillMinutes + tripOverheadMin));
  return {
    activity, hull, miner, minerCount, upgrade: usable, upgradeCount: nUp, m3PerCycle, cycleSec, m3PerHour, holdM3, fillMinutes,
    effectiveM3PerHour, canFly: meets(skills, hull.req), canFit: meets(skills, miner.req) && (!usable || meets(skills, usable.req)),
  };
}

const OPTIONAL = /^ORE |Abyssal|Civilian|Syndicate|'Crop'|'Plow'/;

/** Best fit you can fly and fit with the given skills (by effective m3/hour). */
export function bestFit(
  data: GameData, skills: Skills, tripOverheadMin: number, hullFilter?: (h: HullInfo) => boolean, activity: MiningActivity = 'ore',
): FitYield | null {
  let best: FitYield | null = null;
  const bestUp = upgrades(data, activity).filter((u) => meets(skills, u.req) && !/'|Frigoris/.test(u.name))
    .sort((a, b) => upgradeStrength(b) - upgradeStrength(a))[0] ?? null;
  for (const hull of data.hulls) {
    if (!meets(skills, hull.req) || (hullFilter && !hullFilter(hull))) continue;
    if (hull.name === 'Endurance' && moduleActivity(activity) === 'ore') continue; // ice specialist
    for (const miner of minersFor(data, hull, activity)) {
      if (!meets(skills, miner.req) || OPTIONAL.test(miner.name)) continue; // faction/abyssal fits are optional extras
      const f = computeFit(hull, miner, bestUp, hull.lowSlots, skills, tripOverheadMin);
      if (!best || f.effectiveM3PerHour > best.effectiveM3PerHour) best = f;
    }
  }
  return best;
}

/** The fit the user picked in settings, falling back to the best they can fly. */
export function currentFit(data: GameData, skills: Skills, settings: Settings, shipTypeId: number | null): FitYield | null {
  const activity = settings.miningActivity ?? 'ore';
  const hullId = settings.hullId ?? (shipTypeId && data.hullById.has(shipTypeId) ? shipTypeId : null);
  const hull = hullId ? data.hullById.get(hullId) : undefined;
  if (!hull) return bestFit(data, skills, settings.tripOverheadMin, undefined, activity);
  const miners = minersFor(data, hull, activity);
  const miner =
    (settings.minerId ? miners.find((m) => m.id === settings.minerId) : undefined) ??
    miners.filter((m) => meets(skills, m.req) && !OPTIONAL.test(m.name)).sort((a, b) => b.amount / b.durationMs - a.amount / a.durationMs)[0] ??
    miners[0];
  if (!miner) return null; // this hull can't do this activity
  const ups = upgrades(data, activity);
  const upgrade = settings.upgradeId
    ? ups.find((u) => u.id === settings.upgradeId) ?? null
    : ups.filter((u) => meets(skills, u.req) && !/'|Elara|Filmir|Frigoris/.test(u.name)).sort((a, b) => upgradeStrength(b) - upgradeStrength(a))[0] ?? null;
  return computeFit(hull, miner, upgrade, settings.upgradeCount ?? hull.lowSlots, skills, settings.tripOverheadMin);
}
