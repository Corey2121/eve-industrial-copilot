// Mining-ship losses from zKillboard (last 7 days), by system. Used to score gank risk.
// zKillboard asks API users to cache and keep request rates low: results are cached for an hour.

import { get, set } from 'idb-keyval';

const ZKB = 'https://zkillboard.com/api';
/** Mining Barge, Exhumer, Expedition Frigate groups + Venture, Pioneer hulls. */
const QUERIES = ['groupID/463', 'groupID/543', 'groupID/1283', 'shipTypeID/32880', 'shipTypeID/89240'];
const TTL = 60 * 60e3;

export interface SystemLosses {
  count: number;
  iskLost: number;
  lastKill: string | null;
}

interface ZkbKill { killmail_id: number; killmail_time?: string; solar_system_id?: number; zkb?: { totalValue?: number } }

async function regionLosses(regionId: number): Promise<ZkbKill[]> {
  const key = `zkb:${regionId}`;
  try {
    const hit = (await get(key)) as { at: number; kills: ZkbKill[] } | undefined;
    if (hit && Date.now() - hit.at < TTL) return hit.kills;
  } catch { /* ignore */ }
  const kills: ZkbKill[] = [];
  for (const q of QUERIES) { // sequential: be gentle with zKillboard
    const res = await fetch(`${ZKB}/losses/regionID/${regionId}/${q}/pastSeconds/604800/`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`zKillboard HTTP ${res.status}`);
    const rows = (await res.json()) as ZkbKill[];
    for (const r of rows) kills.push({ killmail_id: r.killmail_id, killmail_time: r.killmail_time, solar_system_id: r.solar_system_id, zkb: { totalValue: r.zkb?.totalValue } });
  }
  try { await set(key, { at: Date.now(), kills }); } catch { /* ignore */ }
  return kills;
}

/** Mining ship losses per system over the last week, for the given regions. */
export async function fetchMiningLosses(regionIds: number[]): Promise<Map<number, SystemLosses>> {
  const out = new Map<number, SystemLosses>();
  const seen = new Set<number>();
  for (const r of regionIds) {
    for (const k of await regionLosses(r)) {
      if (!k.solar_system_id || seen.has(k.killmail_id)) continue;
      seen.add(k.killmail_id);
      const s = out.get(k.solar_system_id) ?? { count: 0, iskLost: 0, lastKill: null };
      s.count++;
      s.iskLost += k.zkb?.totalValue ?? 0;
      if (k.killmail_time && (!s.lastKill || k.killmail_time > s.lastKill)) s.lastKill = k.killmail_time;
      out.set(k.solar_system_id, s);
    }
  }
  return out;
}
