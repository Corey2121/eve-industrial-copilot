import { get, set } from 'idb-keyval';
import { esiGet } from '../esi/client';
import { HUBS, type HistoryStats, type HubId, type PriceBook, type Quote } from '../engine/types';

const FUZZ = 'https://market.fuzzwork.co.uk/aggregates/';
const TTL = { quotes: 15 * 60e3, adjusted: 60 * 60e3, indices: 60 * 60e3, history: 12 * 60 * 60e3 };

async function cached<T>(key: string, ttl: number, load: () => Promise<T>, force = false): Promise<{ value: T; at: number }> {
  if (!force) {
    try {
      const hit = (await get(key)) as { value: T; at: number } | undefined;
      if (hit && Date.now() - hit.at < ttl) return hit;
    } catch { /* IndexedDB unavailable */ }
  }
  const value = await load();
  const rec = { value, at: Date.now() };
  try { await set(key, rec); } catch { /* ignore */ }
  return rec;
}

/** Last cached price book (any age) so the UI has numbers instantly on startup. */
export async function lastPriceBook(hub: HubId): Promise<PriceBook | null> {
  try {
    const q = (await get(`quotes:${hub}`)) as { value: Record<number, Quote>; at: number } | undefined;
    const a = (await get('adjusted')) as { value: Record<number, number> } | undefined;
    const c = (await get('indices:v2')) as { value: { mfg: Record<number, number>; rme: Record<number, number> } } | undefined;
    const h = (await get(`history:${hub}`)) as Record<number, HistoryStats> | undefined;
    if (!q) return null;
    return { hub, fetchedAt: q.at, quotes: q.value, adjusted: a?.value ?? {}, costIndices: c?.value.mfg ?? {}, researchIndices: c?.value.rme ?? {}, history: h ?? {} };
  } catch {
    return null;
  }
}

interface FuzzSide { percentile: string; max: string; min: string; volume: string }

async function fetchFuzzwork(stationId: number, ids: number[]): Promise<Record<number, Quote>> {
  const out: Record<number, Quote> = {};
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (chunk) => {
      const res = await fetch(`${FUZZ}?station=${stationId}&types=${chunk.join(',')}`);
      if (!res.ok) throw new Error(`Fuzzwork HTTP ${res.status}`);
      const j = (await res.json()) as Record<string, { buy: FuzzSide; sell: FuzzSide }>;
      for (const [k, v] of Object.entries(j)) {
        // percentile = volume-weighted price of the best 5% of orders: robust to 0.01 ISK bait orders
        const buy = Number(v.buy.percentile) || Number(v.buy.max) || 0;
        const sell = Number(v.sell.percentile) || Number(v.sell.min) || 0;
        if (buy || sell) out[+k] = { buy, sell, buyVolume: Number(v.buy.volume) || 0, sellVolume: Number(v.sell.volume) || 0 };
      }
    }));
  }
  return out;
}

/** Fallback if Fuzzwork is down: ESI order books (slower — one request per item). */
async function fetchEsiOrders(regionId: number, stationId: number, ids: number[]): Promise<Record<number, Quote>> {
  const out: Record<number, Quote> = {};
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
      try {
        const orders = await esiGet<{ price: number; is_buy_order: boolean; location_id: number; volume_remain: number }[]>(
          `/markets/${regionId}/orders/?order_type=all&type_id=${id}`,
        );
        const here = orders.filter((o) => o.location_id === stationId);
        const buys = here.filter((o) => o.is_buy_order).map((o) => o.price);
        const sells = here.filter((o) => !o.is_buy_order).map((o) => o.price);
        out[id] = { buy: buys.length ? Math.max(...buys) : 0, sell: sells.length ? Math.min(...sells) : 0, buyVolume: 0, sellVolume: 0 };
      } catch { /* skip */ }
    }));
  }
  return out;
}

export async function fetchPriceBook(hub: HubId, typeIds: number[], force = false): Promise<PriceBook> {
  const h = HUBS[hub];
  const ids = [...new Set(typeIds)].sort((a, b) => a - b);
  const [quotes, adjusted, indices] = await Promise.all([
    cached(`quotes:${hub}`, TTL.quotes, async () => {
      try {
        return await fetchFuzzwork(h.stationId, ids);
      } catch (e) {
        console.warn('Fuzzwork unavailable, falling back to ESI orders for core items', e);
        return fetchEsiOrders(h.regionId, h.stationId, ids.slice(0, 120));
      }
    }, force),
    cached('adjusted', TTL.adjusted, async () => {
      const r = await esiGet<{ type_id: number; adjusted_price?: number }[]>('/markets/prices/');
      return Object.fromEntries(r.filter((x) => x.adjusted_price).map((x) => [x.type_id, x.adjusted_price!]));
    }, force),
    cached('indices:v2', TTL.indices, async () => {
      const r = await esiGet<{ solar_system_id: number; cost_indices: { activity: string; cost_index: number }[] }[]>('/industry/systems/');
      const pick = (s: (typeof r)[number], a: string) => s.cost_indices.find((c) => c.activity === a)?.cost_index ?? 0;
      return {
        mfg: Object.fromEntries(r.map((s) => [s.solar_system_id, pick(s, 'manufacturing')])),
        rme: Object.fromEntries(r.map((s) => [s.solar_system_id, pick(s, 'researching_material_efficiency')])),
      };
    }, force),
  ]);
  let history: Record<number, HistoryStats> = {};
  try { history = ((await get(`history:${hub}`)) as Record<number, HistoryStats>) ?? {}; } catch { /* ignore */ }
  return { hub, fetchedAt: quotes.at, quotes: quotes.value, adjusted: adjusted.value, costIndices: indices.value.mfg, researchIndices: indices.value.rme, history };
}

/** Daily traded volume & trend for specific items (ESI market history), cached 12h. */
export async function fetchHistory(hub: HubId, typeIds: number[], existing: Record<number, HistoryStats>): Promise<Record<number, HistoryStats>> {
  const regionId = HUBS[hub].regionId;
  const now = Date.now();
  // re-fetch entries cached before the price series was stored
  const need = typeIds.filter((id) => !existing[id] || !existing[id].series || now - existing[id].fetchedAt > TTL.history);
  const out = { ...existing };
  for (let i = 0; i < need.length; i += 8) {
    await Promise.all(need.slice(i, i + 8).map(async (id) => {
      try {
        const rows = await esiGet<{ date: string; average: number; volume: number }[]>(`/markets/${regionId}/history/?type_id=${id}`);
        const last30 = rows.slice(-30), last7 = rows.slice(-7);
        const avg = (r: typeof rows) => (r.length ? r.reduce((s, x) => s + x.average, 0) / r.length : 0);
        const vol = (r: typeof rows, days: number) => r.reduce((s, x) => s + x.volume, 0) / days;
        out[id] = { avg7: avg(last7), avg30: avg(last30), vol7: vol(last7, 7), vol30: vol(last30, 30), series: last30.map((x) => x.average), fetchedAt: now };
      } catch {
        out[id] = { avg7: 0, avg30: 0, vol7: 0, vol30: 0, fetchedAt: now };
      }
    }));
  }
  try { await set(`history:${hub}`, out); } catch { /* ignore */ }
  return out;
}

/**
 * Quotes for the given items at every trade hub (for hub comparison). Each hub keeps its own
 * 15-minute cache of whatever has been asked for, so repeat lookups are free.
 */
export async function fetchAllHubQuotes(typeIds: number[], force = false): Promise<Record<HubId, Record<number, Quote>>> {
  const ids = [...new Set(typeIds)];
  const out = {} as Record<HubId, Record<number, Quote>>;
  await Promise.all((Object.keys(HUBS) as HubId[]).map(async (hub) => {
    const key = `hubq:${hub}`;
    let rec: { value: Record<number, Quote>; asked: number[]; at: number } | undefined;
    try { rec = (await get(key)) as typeof rec; } catch { /* ignore */ }
    if (!rec || force || Date.now() - rec.at > TTL.quotes) rec = { value: {}, asked: [], at: Date.now() };
    const asked = new Set(rec.asked);
    const missing = ids.filter((id) => !asked.has(id));
    if (missing.length) {
      Object.assign(rec.value, await fetchFuzzwork(HUBS[hub].stationId, missing));
      rec.asked = [...asked, ...missing];
      try { await set(key, rec); } catch { /* ignore */ }
    }
    out[hub] = rec.value;
  }));
  return out;
}
