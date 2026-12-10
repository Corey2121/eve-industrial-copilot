import type { GameData } from '../data/gameData';
import { systemFromLocationName } from '../engine/hubs';
import type {
  AssetStack, Attributes, CharacterData, IndustryJob, JournalEntry, LedgerEntry, MarketOrder, OwnedBlueprint, Planet, QueueEntry, RemapInfo, Skills,
  WalletData, WalletTransaction,
} from '../engine/types';
import { esiGet, esiGetAll, esiPost, EsiError } from './client';

export async function fetchSkills(id: number): Promise<{ skills: Skills; totalSp: number }> {
  const r = await esiGet<{ skills: { skill_id: number; active_skill_level: number; trained_skill_level: number; skillpoints_in_skill: number }[]; total_sp: number }>(
    `/characters/${id}/skills/`, true,
  );
  const skills: Skills = {};
  for (const s of r.skills) skills[s.skill_id] = { level: s.active_skill_level ?? s.trained_skill_level, sp: s.skillpoints_in_skill };
  return { skills, totalSp: r.total_sp };
}

export async function fetchQueue(id: number): Promise<QueueEntry[]> {
  const r = await esiGet<{ skill_id: number; finished_level: number; finish_date?: string }[]>(`/characters/${id}/skillqueue/`, true);
  const now = Date.now();
  return r.filter((q) => !q.finish_date || Date.parse(q.finish_date) > now)
    .map((q) => ({ skillId: q.skill_id, level: q.finished_level, finish: q.finish_date }));
}

export async function fetchAttributes(id: number): Promise<Attributes & { remap: RemapInfo }> {
  const r = await esiGet<Attributes & { bonus_remaps?: number; accrued_remap_cooldown_date?: string }>(`/characters/${id}/attributes/`, true);
  return {
    intelligence: r.intelligence, memory: r.memory, perception: r.perception, willpower: r.willpower, charisma: r.charisma,
    remap: { bonusRemaps: r.bonus_remaps ?? 0, availableAt: r.accrued_remap_cooldown_date ?? null },
  };
}

export async function fetchImplants(id: number): Promise<number[]> {
  return esiGet<number[]>(`/characters/${id}/implants/`, true);
}

export async function fetchOrders(id: number): Promise<MarketOrder[]> {
  const r = await esiGet<{
    order_id: number; type_id: number; region_id: number; location_id: number; price: number;
    volume_total: number; volume_remain: number; is_buy_order?: boolean; issued: string; duration: number;
  }[]>(`/characters/${id}/orders/`, true);
  return r.map((o) => ({
    orderId: o.order_id, typeId: o.type_id, regionId: o.region_id, locationId: o.location_id, price: o.price,
    volumeTotal: o.volume_total, volumeRemain: o.volume_remain, isBuy: Boolean(o.is_buy_order), issued: o.issued, duration: o.duration,
  }));
}

/** Balance, recent market transactions and 30 days of journal. */
export async function fetchWallet(id: number): Promise<WalletData> {
  const [balance, tx, journal] = await Promise.all([
    esiGet<number>(`/characters/${id}/wallet/`, true).catch(() => null),
    esiGet<{ transaction_id: number; date: string; type_id: number; quantity: number; unit_price: number; is_buy: boolean; location_id: number; journal_ref_id: number }[]>(
      `/characters/${id}/wallet/transactions/`, true,
    ),
    esiGetAll<{ id: number; date: string; ref_type: string; amount?: number; context_id?: number; context_id_type?: string }>(`/characters/${id}/wallet/journal/`, true, 20),
  ]);
  const transactions: WalletTransaction[] = tx.map((t) => ({
    id: t.transaction_id, date: t.date, typeId: t.type_id, quantity: t.quantity, unitPrice: t.unit_price,
    isBuy: t.is_buy, locationId: t.location_id, journalRefId: t.journal_ref_id,
  }));
  const j: JournalEntry[] = journal.map((e) => ({ id: e.id, date: e.date, refType: e.ref_type, amount: e.amount ?? 0, contextId: e.context_id, contextType: e.context_id_type }));
  return { balance, transactions, journal: j };
}

/** Public order book for one item in a region (both sides). ESI caches this for 5 minutes. */
export async function fetchRegionOrders(regionId: number, typeId: number) {
  return esiGetAll<{ order_id: number; price: number; is_buy_order: boolean; location_id: number; volume_remain: number }>(
    `/markets/${regionId}/orders/?order_type=all&type_id=${typeId}`, false, 5,
  );
}

export async function fetchShipAndLocation(id: number) {
  const [ship, loc] = await Promise.all([
    esiGet<{ ship_type_id: number }>(`/characters/${id}/ship/`, true).catch(() => null),
    esiGet<{ solar_system_id: number; station_id?: number; structure_id?: number }>(`/characters/${id}/location/`, true).catch(() => null),
  ]);
  return {
    shipTypeId: ship?.ship_type_id ?? null,
    location: loc ? { systemId: loc.solar_system_id, stationId: loc.station_id, structureId: loc.structure_id } : null,
  };
}

interface RawAsset { item_id: number; type_id: number; quantity: number; location_id: number; location_type: string; location_flag: string }

/** Assets relevant to industry (ore, minerals, PI), rolled up to the station/structure they sit in. */
export async function fetchAssets(id: number, data: GameData): Promise<AssetStack[]> {
  const raw = await esiGetAll<RawAsset>(`/characters/${id}/assets/`, true);
  const byItem = new Map(raw.map((a) => [a.item_id, a]));
  const rootOf = (a: RawAsset): number => {
    let cur = a;
    for (let i = 0; i < 10; i++) {
      const parent = byItem.get(cur.location_id);
      if (!parent) return cur.location_id;
      cur = parent;
    }
    return cur.location_id;
  };
  const relevant = (t: number) => data.oreById.has(t) || data.minerals.includes(t) || data.pi.tier.has(t);
  const agg = new Map<string, AssetStack>();
  for (const a of raw) {
    if (!relevant(a.type_id)) continue;
    const loc = rootOf(a);
    const key = `${a.type_id}:${loc}`;
    const prev = agg.get(key) ?? { typeId: a.type_id, quantity: 0, locationId: loc };
    prev.quantity += a.quantity;
    agg.set(key, prev);
  }
  const stacks = [...agg.values()];
  const names = await resolveLocationNames([...new Set(stacks.map((s) => s.locationId))]);
  stacks.forEach((s) => {
    s.locationName = names.get(s.locationId);
    s.systemId = structureSystems.get(s.locationId) ?? systemFromLocationName(data, s.locationName) ?? undefined;
  });
  return stacks;
}

const structureSystems = new Map<number, number>();

export async function resolveLocationNames(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const stations = ids.filter((i) => i >= 60_000_000 && i < 64_000_000 || (i >= 30_000_000 && i < 33_000_000));
  if (stations.length) {
    try {
      const r = await esiPost<{ id: number; name: string }[]>('/universe/names/', stations);
      r.forEach((x) => out.set(x.id, x.name));
    } catch { /* ignore */ }
  }
  const structures = ids.filter((i) => i > 1_000_000_000_000);
  await Promise.all(structures.map(async (sid) => {
    try {
      const s = await esiGet<{ name: string; solar_system_id?: number }>(`/universe/structures/${sid}/`, true);
      out.set(sid, s.name);
      if (s.solar_system_id) structureSystems.set(sid, s.solar_system_id);
    } catch {
      out.set(sid, `Structure ${sid}`);
    }
  }));
  for (const i of ids) if (!out.has(i)) out.set(i, i < 1e9 ? `Location ${i}` : `Container/hangar ${i}`);
  return out;
}

export async function fetchBlueprints(id: number): Promise<OwnedBlueprint[]> {
  const r = await esiGetAll<{ type_id: number; material_efficiency: number; time_efficiency: number; runs: number; quantity: number }>(
    `/characters/${id}/blueprints/`, true,
  );
  return r.map((b) => ({ typeId: b.type_id, me: b.material_efficiency, te: b.time_efficiency, runs: b.runs, quantity: b.quantity }));
}

export async function fetchJobs(id: number): Promise<IndustryJob[]> {
  const r = await esiGet<{ job_id: number; activity_id: number; blueprint_type_id: number; product_type_id?: number; runs: number; end_date: string; status: string }[]>(
    `/characters/${id}/industry/jobs/`, true,
  );
  return r.map((j) => ({ jobId: j.job_id, activityId: j.activity_id, blueprintTypeId: j.blueprint_type_id, productTypeId: j.product_type_id, runs: j.runs, endDate: j.end_date, status: j.status }));
}

export async function fetchPlanets(id: number): Promise<Planet[]> {
  const list = await esiGet<{ planet_id: number; planet_type: string; solar_system_id: number; upgrade_level: number; last_update?: string }[]>(
    `/characters/${id}/planets/`, true,
  );
  return Promise.all(list.map(async (p) => {
    const [info, layout] = await Promise.all([
      esiGet<{ name: string }>(`/universe/planets/${p.planet_id}/`).catch(() => null),
      esiGet<{ pins: {
        pin_id: number; type_id: number; schematic_id?: number; install_time?: string; expiry_time?: string;
        extractor_details?: { product_type_id?: number; cycle_time?: number; qty_per_cycle?: number };
        contents?: { type_id: number; amount: number }[];
      }[] }>(`/characters/${id}/planets/${p.planet_id}/`, true).catch(() => ({ pins: [] })),
    ]);
    return {
      planetId: p.planet_id,
      name: info?.name ?? `Planet ${p.planet_id}`,
      planetType: p.planet_type,
      systemId: p.solar_system_id,
      upgradeLevel: p.upgrade_level,
      lastUpdate: p.last_update,
      pins: layout.pins.map((pin) => ({
        pinId: pin.pin_id,
        typeId: pin.type_id,
        schematicId: pin.schematic_id,
        contents: pin.contents?.map((c) => ({ typeId: c.type_id, amount: c.amount })),
        extractor: pin.extractor_details?.product_type_id
          ? {
              productTypeId: pin.extractor_details.product_type_id,
              cycleTime: pin.extractor_details.cycle_time ?? 0,
              qtyPerCycle: pin.extractor_details.qty_per_cycle ?? 0,
              installTime: pin.install_time,
              expiryTime: pin.expiry_time,
            }
          : undefined,
      })),
    } satisfies Planet;
  }));
}

/** Reads saved fittings and returns the mining setup for the ship you're sitting in, if any. */
export async function fetchMiningFit(id: number, data: GameData, shipTypeId: number | null) {
  try {
    const fits = await esiGet<{ name: string; ship_type_id: number; items: { type_id: number; quantity: number; flag: string }[] }[]>(
      `/characters/${id}/fittings/`, true,
    );
    const mining = fits.filter((f) => data.hullById.has(f.ship_type_id));
    const fit = mining.find((f) => f.ship_type_id === shipTypeId) ?? null;
    if (!fit) return null;
    let minerId: number | null = null, upgradeId: number | null = null, upgradeCount = 0;
    for (const it of fit.items) {
      const m = data.moduleById.get(it.type_id);
      if (m?.kind === 'miner') minerId = m.id;
      if (m?.kind === 'upgrade') { upgradeId = m.id; upgradeCount += it.quantity || 1; }
    }
    return { name: fit.name, hullId: fit.ship_type_id, minerId, upgradeId, upgradeCount };
  } catch (e) {
    if (e instanceof EsiError && e.status === 403) return null;
    throw e;
  }
}

/** Personal mining ledger (last 30 days, ESI updates it about every 10 minutes). */
export async function fetchMiningLedger(id: number): Promise<LedgerEntry[]> {
  const r = await esiGetAll<{ date: string; quantity: number; solar_system_id: number; type_id: number }>(`/characters/${id}/mining/`, true);
  return r.map((e) => ({ date: e.date, typeId: e.type_id, quantity: e.quantity, systemId: e.solar_system_id }));
}

export async function setWaypoint(systemId: number) {
  await esiPost(`/ui/autopilot/waypoint/?add_to_beginning=false&clear_other_waypoints=true&destination_id=${systemId}`, undefined, true);
}

export async function fetchTelemetry() {
  const [kills, jumps] = await Promise.all([
    esiGet<{ system_id: number; ship_kills: number; pod_kills: number; npc_kills: number }[]>('/universe/system_kills/'),
    esiGet<{ system_id: number; ship_jumps: number }[]>('/universe/system_jumps/'),
  ]);
  return {
    kills: new Map(kills.map((k) => [k.system_id, { ship: k.ship_kills, pod: k.pod_kills, npc: k.npc_kills }])),
    jumps: new Map(jumps.map((j) => [j.system_id, j.ship_jumps])),
  };
}

export const DEMO_CHARACTER: CharacterData = {
  id: 0,
  name: 'Demo Pilot',
  isDemo: true,
  skills: Object.fromEntries(Object.entries({
    3386: 3, 3410: 2, 22578: 2, 32918: 3, 89241: 1, 3327: 2, 3380: 3, 3387: 2, 3385: 2, 60377: 1, 3402: 3,
    2505: 3, 2495: 3, 2406: 1, 3436: 3, 16622: 1, 3446: 0, 3443: 2,
  }).map(([k, v]) => [k, { level: v, sp: 250 * Math.pow(Math.sqrt(32), v - 1) }])),
  queue: [],
  attributes: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 },
  shipTypeId: 89240,
  location: { systemId: 30002187 },
  assets: [
    { typeId: 62528, quantity: 42000, locationId: 60008494, locationName: 'Amarr VIII (Oris) - Emperor Family Academy' },
    { typeId: 62536, quantity: 18500, locationId: 60008494, locationName: 'Amarr VIII (Oris) - Emperor Family Academy' },
    { typeId: 1228, quantity: 65000, locationId: 60008494, locationName: 'Amarr VIII (Oris) - Emperor Family Academy' },
    { typeId: 62524, quantity: 30000, locationId: 60008494, locationName: 'Amarr VIII (Oris) - Emperor Family Academy' },
    { typeId: 34, quantity: 250000, locationId: 60008494, locationName: 'Amarr VIII (Oris) - Emperor Family Academy' },
  ],
  blueprints: [],
  planets: [],
  jobs: [],
  lastSync: {},
};
