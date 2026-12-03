import type { GameData, HullInfo, ModuleInfo } from '../data/gameData';
import { lvl, meets, SKILL } from './skills';
import type { Settings, Skills } from './types';

type Miner = Extract<ModuleInfo, { kind: 'miner' }>;
type Upgrade = Extract<ModuleInfo, { kind: 'upgrade' }>;

export interface FitYield {
  hull: HullInfo;
  miner: Miner;
  minerCount: number;
  upgrade: Upgrade | null;
  upgradeCount: number;
  m3PerCycle: number; // all miners, one cycle
  cycleSec: number;
  m3PerHour: number;
  holdM3: number;
  fillMinutes: number;
  effectiveM3PerHour: number; // after hauling/docking overhead
  canFly: boolean;
  canFit: boolean;
}

/** Hull bonus multiplier to ore mining amount, from SDE dogma attributes + your skills. */
function hullYieldMultiplier(h: HullInfo, skills: Skills): number {
  const b = h.bonuses;
  let role = 1;
  if (b.roleOreYieldPct) role = 1 + b.roleOreYieldPct / 100;
  else if (b.roleOreYieldPctDestroyer) role = 1 + b.roleOreYieldPctDestroyer / 100;
  else if (b.miningAmountMultiplier) role = b.miningAmountMultiplier;
  const perLevel =
    (1 + ((b.miningFrigateYieldPct ?? 0) / 100) * lvl(skills, SKILL.MINING_FRIGATE)) *
    (1 + ((b.expeditionFrigateYieldPct ?? 0) / 100) * lvl(skills, SKILL.EXPEDITION_FRIGATES)) *
    (1 + ((b.bargeYieldPct ?? 0) / 100) * lvl(skills, SKILL.MINING_BARGE)) *
    (1 + ((b.exhumerYieldPct ?? 0) / 100) * lvl(skills, SKILL.EXHUMERS)) *
    (1 + ((b.oreDestroyerYieldPct ?? 0) / 100) * lvl(skills, SKILL.MINING_DESTROYER));
  return role * perLevel;
}

function hullDurationMultiplier(h: HullInfo, skills: Skills): number {
  const b = h.bonuses;
  return (
    (1 + (b.roleOreDurationPct ?? 0) / 100) *
    (1 + ((b.exhumerDurationPct ?? 0) / 100) * lvl(skills, SKILL.EXHUMERS)) *
    (1 + ((b.oreDestroyerDurationPct ?? 0) / 100) * lvl(skills, SKILL.MINING_DESTROYER))
  );
}

function holdMultiplier(h: HullInfo, skills: Skills): number {
  const b = h.bonuses;
  return (1 + ((b.bargeHoldPct ?? 0) / 100) * lvl(skills, SKILL.MINING_BARGE)) *
    (1 + ((b.exhumerHoldPct ?? 0) / 100) * lvl(skills, SKILL.EXHUMERS));
}

export function minersFor(data: GameData, hull: HullInfo): Miner[] {
  return data.modules.filter((m): m is Miner => m.kind === 'miner' && m.strip === hull.usesStrip && !m.deepCore);
}
export function upgrades(data: GameData): Upgrade[] {
  return data.modules.filter((m): m is Upgrade => m.kind === 'upgrade');
}

export function computeFit(
  hull: HullInfo, miner: Miner, upgrade: Upgrade | null, upgradeCount: number,
  skills: Skills, tripOverheadMin: number,
): FitYield {
  const minerCount = Math.max(1, hull.turrets);
  const nUp = upgrade ? Math.min(upgradeCount, hull.lowSlots) : 0;
  const skillMult = (1 + 0.05 * lvl(skills, SKILL.MINING)) * (1 + 0.05 * lvl(skills, SKILL.ASTROGEOLOGY));
  const upMult = upgrade ? Math.pow(1 + upgrade.bonusPct / 100, nUp) : 1;
  const perModule = miner.amount * hullYieldMultiplier(hull, skills) * skillMult * upMult;
  const cycleSec = (miner.durationMs / 1000) * hullDurationMultiplier(hull, skills);
  const m3PerCycle = perModule * minerCount;
  const m3PerHour = (m3PerCycle / cycleSec) * 3600;
  const holdM3 = hull.hold * holdMultiplier(hull, skills);
  const fillMinutes = holdM3 / (m3PerHour / 60);
  const effectiveM3PerHour = m3PerHour * (fillMinutes / (fillMinutes + tripOverheadMin));
  return {
    hull, miner, minerCount, upgrade, upgradeCount: nUp, m3PerCycle, cycleSec, m3PerHour, holdM3, fillMinutes,
    effectiveM3PerHour, canFly: meets(skills, hull.req), canFit: meets(skills, miner.req) && (!upgrade || meets(skills, upgrade.req)),
  };
}

/** Best fit you can fly and fit with the given skills (by effective m3/hour). */
export function bestFit(data: GameData, skills: Skills, tripOverheadMin: number, hullFilter?: (h: HullInfo) => boolean): FitYield | null {
  let best: FitYield | null = null;
  const ups = upgrades(data).filter((u) => meets(skills, u.req));
  const bestUp = ups.sort((a, b) => b.bonusPct - a.bonusPct)[0] ?? null;
  for (const hull of data.hulls) {
    if (!meets(skills, hull.req) || (hullFilter && !hullFilter(hull))) continue;
    if (hull.name === 'Endurance') continue; // ice specialist
    for (const miner of minersFor(data, hull)) {
      if (!meets(skills, miner.req) || /^ORE |Abyssal|Civilian/.test(miner.name)) continue; // faction/abyssal fits are optional extras
      const f = computeFit(hull, miner, bestUp, hull.lowSlots, skills, tripOverheadMin);
      if (!best || f.effectiveM3PerHour > best.effectiveM3PerHour) best = f;
    }
  }
  return best;
}

/** The fit the user picked in settings, falling back to the best they can fly. */
export function currentFit(data: GameData, skills: Skills, settings: Settings, shipTypeId: number | null): FitYield | null {
  const hullId = settings.hullId ?? (shipTypeId && data.hullById.has(shipTypeId) ? shipTypeId : null);
  const hull = hullId ? data.hullById.get(hullId) : undefined;
  if (!hull) return bestFit(data, skills, settings.tripOverheadMin);
  const miners = minersFor(data, hull);
  const miner =
    (settings.minerId ? (miners.find((m) => m.id === settings.minerId) as Miner | undefined) : undefined) ??
    miners.filter((m) => meets(skills, m.req) && !/^ORE |Abyssal|Civilian/.test(m.name)).sort((a, b) => b.amount / b.durationMs - a.amount / a.durationMs)[0] ??
    miners[0];
  if (!miner) return null;
  const ups = upgrades(data);
  const upgrade = settings.upgradeId
    ? ups.find((u) => u.id === settings.upgradeId) ?? null
    : ups.filter((u) => meets(skills, u.req) && !/'|Elara|Filmir/.test(u.name)).sort((a, b) => b.bonusPct - a.bonusPct)[0] ?? null;
  return computeFit(hull, miner, upgrade, settings.upgradeCount ?? hull.lowSlots, skills, settings.tripOverheadMin);
}
