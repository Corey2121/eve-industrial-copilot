// Hub comparison: sell the same items at each of the five trade hubs, minus the cost of
// hauling them there (m³ × ISK per m³ per jump × jumps, preferring high-sec routes).

import type { GameData } from '../data/gameData';
import type { Fees } from './fees';
import { isHighsec } from './systems';
import { HUBS, type HubId, type Quote, type Settings } from './types';

/** Gate jumps between two systems; high-sec only when asked and possible. */
export function jumpsBetween(data: GameData, fromSystemId: number, toSystemId: number, avoidLowsec: boolean): { jumps: number; highsecOnly: boolean } | null {
  const from = data.map.indexById.get(fromSystemId), to = data.map.indexById.get(toSystemId);
  if (from == null || to == null) return null;
  const bfs = (safe: boolean) => {
    const dist = new Map<number, number>([[from, 0]]);
    const q = [from];
    while (q.length) {
      const i = q.shift()!;
      if (i === to) return dist.get(i)!;
      for (const n of data.map.adj[i]) {
        if (dist.has(n) || (safe && !isHighsec(data.map.sec[n]))) continue;
        dist.set(n, dist.get(i)! + 1);
        q.push(n);
      }
    }
    return null;
  };
  if (avoidLowsec) {
    const safe = bfs(true);
    if (safe != null) return { jumps: safe, highsecOnly: true };
  }
  const any = bfs(false);
  return any == null ? null : { jumps: any, highsecOnly: false };
}

const routeCache = new Map<string, ReturnType<typeof jumpsBetween>>();
function cachedJumps(data: GameData, a: number, b: number, avoid: boolean) {
  const k = `${a}:${b}:${avoid}`;
  if (!routeCache.has(k)) routeCache.set(k, jumpsBetween(data, a, b, avoid));
  return routeCache.get(k)!;
}

export interface HubRow {
  hub: HubId;
  name: string;
  jumps: number | null;
  highsecOnly: boolean;
  /** Net ISK selling into buy orders there (after tax). */
  instant: number;
  /** Net ISK listing sell orders there (after tax + broker). */
  list: number;
  haulCost: number;
  netInstant: number;
  netList: number;
  /** Items with no buy orders at this hub. */
  missing: number;
}

export function compareHubs(
  data: GameData, items: { typeId: number; qty: number }[], quotes: Partial<Record<HubId, Record<number, Quote>>>,
  fromSystemId: number | null, settings: Settings, f: Fees,
): HubRow[] {
  const m3 = items.reduce((s, i) => s + i.qty * (data.types.get(i.typeId)?.vol ?? 0), 0);
  const rows: HubRow[] = [];
  for (const hub of Object.keys(HUBS) as HubId[]) {
    const q = quotes[hub];
    if (!q) continue;
    let instant = 0, list = 0, missing = 0;
    for (const { typeId, qty } of items) {
      const p = q[typeId];
      if (!p?.buy) missing++;
      instant += qty * (p?.buy ?? 0) * f.keepInstant;
      list += qty * (p?.sell ?? 0) * f.keepList;
    }
    const route = fromSystemId != null ? cachedJumps(data, fromSystemId, HUBS[hub].systemId, settings.haulAvoidLowsec) : null;
    const jumps = route?.jumps ?? null;
    const haulCost = jumps != null ? m3 * settings.haulIskPerM3Jump * jumps : 0;
    rows.push({
      hub, name: HUBS[hub].name, jumps, highsecOnly: route?.highsecOnly ?? false, instant, list, haulCost,
      netInstant: instant - haulCost, netList: list - haulCost, missing,
    });
  }
  return rows.sort((a, b) => b.netInstant - a.netInstant);
}

/** Best system for a location name: the longest prefix that is a solar system ("Amarr VIII (Oris) - …" → Amarr). */
export function systemFromLocationName(data: GameData, name: string | undefined): number | null {
  if (!name) return null;
  const head = name.split(' - ')[0];
  const words = head.split(' ');
  for (let n = words.length; n >= 1; n--) {
    const idx = data.map.indexByName.get(words.slice(0, n).join(' ').toLowerCase());
    if (idx != null) return data.map.ids[idx];
  }
  return null;
}
