// Mining ledger calibration: what you actually mined (ESI /characters/{id}/mining/), valued at
// today's prices, turned into real hours/week and compared with the best option you could mine.

import type { GameData, MiningActivity, OreInfo } from '../data/gameData';
import type { MiningOption } from './activities';
import type { LedgerEntry } from './types';

const DAY = 86_400_000;

export interface LedgerSummary {
  windowDays: number;
  activeDays: number;
  totalM3: number;
  totalIsk: number;
  avgIskPerM3: number;
  byOre: { typeId: number; name: string; activity: MiningActivity; units: number; m3: number; isk: number }[];
  bySystem: { systemId: number; name: string; sec: number; m3: number; isk: number }[];
  byDay: { date: string; m3: number; isk: number }[];
  /** Hours of mining per week implied by the volume mined and your fit's m³/hour. */
  hoursPerWeek: number | null;
  /** A better option within your risk tolerance for the activity you mine most. */
  suggestion: { from: string; to: MiningOption; gainPct: number; weeklyGain: number } | null;
}

export const activityOf = (o: OreInfo | undefined): MiningActivity =>
  !o ? 'ore' : o.kind === 'asteroid' ? 'ore' : o.kind;

export interface LedgerDeps {
  /** ISK per unit of a raw ore/ice/gas type, cashed out its best way. */
  valuePerUnit: (ore: OreInfo) => number;
  /** Effective m³/hour of your fit for an activity (null if you can't do it). */
  m3PerHour: (a: MiningActivity) => number | null;
  /** Ranked options (rankMiningOptions) used for the suggestion. */
  options: MiningOption[];
}

export function summarizeLedger(data: GameData, entries: LedgerEntry[], deps: LedgerDeps, now = Date.now(), windowDays = 30): LedgerSummary {
  const since = now - windowDays * DAY;
  const recent = entries.filter((e) => Date.parse(e.date) >= since - DAY);
  const ores = new Map<number, LedgerSummary['byOre'][number]>();
  const systems = new Map<number, LedgerSummary['bySystem'][number]>();
  const days = new Map<string, LedgerSummary['byDay'][number]>();
  const hoursByActivity = new Map<MiningActivity, number>();
  let totalM3 = 0, totalIsk = 0, unknownRateM3 = 0;
  const unitValue = new Map<number, number>();

  for (const e of recent) {
    const ore = data.oreById.get(e.typeId);
    const vol = ore?.vol ?? data.types.get(e.typeId)?.vol ?? 0;
    const m3 = e.quantity * vol;
    if (ore && !unitValue.has(ore.id)) unitValue.set(ore.id, deps.valuePerUnit(ore));
    const isk = e.quantity * (ore ? unitValue.get(ore.id)! : 0);
    const act = activityOf(ore);
    totalM3 += m3; totalIsk += isk;

    const o = ores.get(e.typeId) ?? { typeId: e.typeId, name: data.types.get(e.typeId)?.name ?? `#${e.typeId}`, activity: act, units: 0, m3: 0, isk: 0 };
    o.units += e.quantity; o.m3 += m3; o.isk += isk;
    ores.set(e.typeId, o);

    const idx = data.map.indexById.get(e.systemId);
    const s = systems.get(e.systemId) ?? { systemId: e.systemId, name: idx != null ? data.map.names[idx] : `#${e.systemId}`, sec: idx != null ? data.map.sec[idx] : 0, m3: 0, isk: 0 };
    s.m3 += m3; s.isk += isk;
    systems.set(e.systemId, s);

    const d = days.get(e.date) ?? { date: e.date, m3: 0, isk: 0 };
    d.m3 += m3; d.isk += isk;
    days.set(e.date, d);

    const rate = deps.m3PerHour(act);
    if (rate && rate > 0) hoursByActivity.set(act, (hoursByActivity.get(act) ?? 0) + m3 / rate);
    else unknownRateM3 += m3;
  }

  // Weeks covered: from your first entry in the window (a new ledger shouldn't dilute the average)
  const first = recent.reduce((m, e) => Math.min(m, Date.parse(e.date)), now);
  const weeks = Math.max(1, Math.min(windowDays, (now - first) / DAY + 1) / 7);
  const totalHours = [...hoursByActivity.values()].reduce((a, b) => a + b, 0);
  const hoursPerWeek = recent.length && totalHours > 0 && unknownRateM3 < totalM3 ? totalHours / weeks : null;

  // Suggestion: for the activity you mine most, is there a better-paying option within your risk?
  let suggestion: LedgerSummary['suggestion'] = null;
  const byOre = [...ores.values()].sort((a, b) => b.isk - a.isk);
  const mainAct = [...hoursByActivity.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (mainAct && hoursPerWeek) {
    const mine = byOre.filter((o) => o.activity === mainAct);
    const m3 = mine.reduce((s, o) => s + o.m3, 0), isk = mine.reduce((s, o) => s + o.isk, 0);
    const yours = m3 > 0 ? isk / m3 : 0;
    const best = deps.options.find((o) => o.activity === mainAct && o.withinRisk && o.iskPerHour > 0);
    if (best && yours > 0 && best.iskPerM3 > yours * 1.1) {
      const rate = deps.m3PerHour(mainAct) ?? 0;
      const hours = hoursByActivity.get(mainAct)! / weeks;
      suggestion = {
        from: mine.slice(0, 3).map((o) => o.name).join(', '), to: best,
        gainPct: (best.iskPerM3 / yours - 1) * 100,
        weeklyGain: (best.iskPerM3 - yours) * rate * hours,
      };
    }
  }

  return {
    windowDays, activeDays: days.size, totalM3, totalIsk, avgIskPerM3: totalM3 > 0 ? totalIsk / totalM3 : 0,
    byOre, bySystem: [...systems.values()].sort((a, b) => b.isk - a.isk),
    byDay: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    hoursPerWeek, suggestion,
  };
}
