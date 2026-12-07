import type { GameData } from '../data/gameData';
import { resourcesForSystem, type OreZone } from './oreZones';

export interface SystemRow {
  index: number;
  id: number;
  name: string;
  region: string;
  jumps: number;
  sec: number; // raw
  displaySec: number; // as shown in game
  borderHighsec: boolean; // high-sec with a gate into low/null-sec
  ores: string[];
  shipKills: number;
  podKills: number;
  npcKills: number;
  shipJumps: number;
  /** Mining ships lost here in the last 7 days (zKillboard), null if not loaded. */
  miningLosses: number | null;
  score: number;
}

/** EVE shows security rounded to one decimal, except 0.0 < s < 0.05 which displays as 0.1. */
export function displaySec(s: number): number {
  if (s > 0 && s < 0.05) return 0.1;
  return Math.round(s * 10) / 10;
}

export function isHighsec(s: number) {
  return displaySec(s) >= 0.5;
}

export interface Telemetry {
  kills: Map<number, { ship: number; pod: number; npc: number }>;
  jumps: Map<number, number>;
}

/** Breadth-first search over the local star map — instant, no API calls. */
export function systemsWithin(data: GameData, originIndex: number, maxJumps: number): Map<number, number> {
  const dist = new Map<number, number>([[originIndex, 0]]);
  const queue = [originIndex];
  while (queue.length) {
    const i = queue.shift()!;
    const d = dist.get(i)!;
    if (d >= maxJumps) continue;
    for (const n of data.map.adj[i]) {
      if (!dist.has(n)) { dist.set(n, d + 1); queue.push(n); }
    }
  }
  return dist;
}

export function scanSystems(
  data: GameData, originIndex: number, maxJumps: number, tel: Telemetry | null,
  losses: Map<number, { count: number }> | null = null, kinds: OreZone['kind'][] = ['asteroid'],
): SystemRow[] {
  const { map } = data;
  const rows: SystemRow[] = [];
  for (const [i, jumps] of systemsWithin(data, originIndex, maxJumps)) {
    const sec = map.sec[i];
    const hs = isHighsec(sec);
    const borderHighsec = hs && map.adj[i].some((n) => !isHighsec(map.sec[n]));
    const id = map.ids[i];
    const k = tel?.kills.get(id) ?? { ship: 0, pod: 0, npc: 0 };
    const shipJumps = tel?.jumps.get(id) ?? 0;
    const region = map.regions[map.region[i]] ?? '';
    const ores = resourcesForSystem(sec, borderHighsec && displaySec(sec) === 0.5, region, kinds);
    const lost = losses ? losses.get(id)?.count ?? 0 : null;
    const score = (borderHighsec && displaySec(sec) === 0.5 && kinds.includes('asteroid') ? 30 : 0) + ores.length * 3 - (k.ship + k.pod) * 12 -
      (lost ?? 0) * 15 - shipJumps / 50 - jumps * 2 - (hs ? 0 : 25);
    rows.push({
      index: i, id, name: map.names[i], region, jumps, sec, miningLosses: lost,
      displaySec: displaySec(sec), borderHighsec, ores,
      shipKills: k.ship, podKills: k.pod, npcKills: k.npc, shipJumps, score,
    });
  }
  return rows.sort((a, b) => b.score - a.score);
}

/** Shortest gate route (system indices), or null if unreachable. */
export function route(data: GameData, from: number, to: number): number[] | null {
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  while (q.length) {
    const i = q.shift()!;
    if (i === to) break;
    for (const n of data.map.adj[i]) if (!prev.has(n)) { prev.set(n, i); q.push(n); }
  }
  if (!prev.has(to)) return null;
  const path: number[] = [];
  for (let c = to; c !== -1; c = prev.get(c)!) path.unshift(c);
  return path;
}
