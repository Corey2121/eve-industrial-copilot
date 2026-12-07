// Ranks everything you could mine — asteroid ore, moon ore, ice and gas — by ISK/hour for
// your skills, ship options and current prices. Shared by the Mining tab and the planner.

import type { GameData, MiningActivity, OreInfo } from '../data/gameData';
import { bestFit, currentFit, moduleActivity, type FitYield } from './mining';
import { RISK_LIMIT, zoneFor, type OreZone } from './oreZones';
import type { PriceCtx } from './pricing';
import { baseOres, valueOre } from './reprocess';
import type { Settings, Skills } from './types';

export const ACTIVITIES: MiningActivity[] = ['ore', 'moon', 'ice', 'gas'];
const KIND: Record<MiningActivity, OreInfo['kind']> = { ore: 'asteroid', moon: 'moon', ice: 'ice', gas: 'gas' };

export interface MiningOption {
  activity: MiningActivity;
  ore: OreInfo;
  zone: OreZone;
  iskPerM3: number;
  how: 'sell' | 'reprocess' | 'list' | 'reprocess & list';
  fit: FitYield | null;
  iskPerHour: number;
  unitsPerHour: number;
  withinRisk: boolean;
}

/** ISK per m³ of an ore/ice/gas cashed out its best way. */
export function iskPerM3(data: GameData, ore: OreInfo, skills: Skills, settings: Settings, ctx: PriceCtx): { perM3: number; how: MiningOption['how'] } {
  const units = Math.max(ore.portion, Math.round(100_000 / Math.max(ore.vol, 0.01)));
  const v = valueOre(data, ore, units, skills, settings, ctx);
  const opts: [number, MiningOption['how']][] = [[v.sellInstant, 'sell'], [v.reprocessInstant, 'reprocess']];
  if (settings.sellMode === 'list') opts.push([v.sellList, 'list'], [v.reprocessList, 'reprocess & list']);
  const [isk, how] = opts.reduce((a, b) => (b[0] > a[0] ? b : a));
  return { perM3: isk / (units * ore.vol), how };
}

export interface RankOptions {
  /** Fit per activity: 'best' = best you can fly, 'current' = the one picked in the Mining tab. */
  fits?: 'best' | 'current';
  shipTypeId?: number | null;
  activities?: MiningActivity[];
}

export function rankMiningOptions(
  data: GameData, skills: Skills, settings: Settings, ctx: PriceCtx, opts: RankOptions = {},
): MiningOption[] {
  const limit = RISK_LIMIT[settings.riskTolerance];
  const out: MiningOption[] = [];
  for (const activity of opts.activities ?? ACTIVITIES) {
    const fit = opts.fits === 'current'
      ? currentFit(data, skills, { ...settings, miningActivity: activity }, opts.shipTypeId ?? null)
      : bestFit(data, skills, settings.tripOverheadMin, undefined, activity);
    for (const ore of baseOres(data, [KIND[activity]])) {
      const zone = zoneFor(ore.family, ore.groupName);
      if (!zone) continue;
      const { perM3, how } = iskPerM3(data, ore, skills, settings, ctx);
      if (!(perM3 > 0)) continue;
      const m3h = fit && fit.activity === moduleActivity(activity) ? fit.effectiveM3PerHour : 0;
      out.push({
        activity, ore, zone, iskPerM3: perM3, how, fit, iskPerHour: perM3 * m3h,
        unitsPerHour: m3h / Math.max(ore.vol, 0.01), withinRisk: zone.risk <= limit,
      });
    }
  }
  return out.sort((a, b) => Number(b.withinRisk) - Number(a.withinRisk) || b.iskPerHour - a.iskPerHour);
}

/**
 * Activities the planner may count on. Moon ore needs a corp moon drill, so it is only counted
 * when you've said you have access (or are looking at it in the Mining tab).
 */
export function plannerActivities(settings: Settings): MiningActivity[] {
  return settings.moonAccess || settings.miningActivity === 'moon' ? ACTIVITIES : ['ore', 'ice', 'gas'];
}
