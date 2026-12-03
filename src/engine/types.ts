// Shared state shapes used by the engine (pure functions) and the stores.

export type HubId = 'jita' | 'amarr' | 'dodixie' | 'rens' | 'hek';
export type Space = 'hs' | 'ls' | 'ns';
export type Rig = 'none' | 't1' | 't2';

export const HUBS: Record<HubId, { name: string; stationId: number; regionId: number; systemId: number }> = {
  jita: { name: 'Jita 4-4', stationId: 60003760, regionId: 10000002, systemId: 30000142 },
  amarr: { name: 'Amarr VIII', stationId: 60008494, regionId: 10000043, systemId: 30002187 },
  dodixie: { name: 'Dodixie IX', stationId: 60011866, regionId: 10000032, systemId: 30002659 },
  rens: { name: 'Rens VI', stationId: 60004588, regionId: 10000030, systemId: 30002510 },
  hek: { name: 'Hek VIII', stationId: 60005686, regionId: 10000042, systemId: 30002053 },
};

export interface Settings {
  hub: HubId;
  // Trading
  salesTaxBasePct: number; // NPC base sales tax before Accounting
  brokerFeeBasePct: number; // NPC base broker fee before Broker Relations
  brokerFeeOverridePct: number | null; // player structure broker fee
  sellMode: 'instant' | 'list'; // sell into buy orders vs list sell orders
  // Reprocessing
  refinery: { kind: 'npc' | 'athanor' | 'tatara'; rig: Rig; space: Space; overrideBasePct: number | null; taxPct: number; implantPct: number };
  // Manufacturing
  factory: { kind: 'npc' | 'raitaru' | 'azbel' | 'sotiyo'; meRig: Rig; space: Space; facilityTaxPct: number; systemName: string; costIndexOverridePct: number | null };
  defaultMe: number;
  defaultTe: number;
  ownedBlueprintsOnly: boolean;
  marketSharePct: number; // share of daily traded volume you expect to sell
  sellThroughDays: number; // how many days of sales a build plan may target
  // Mining
  hullId: number | null; // null = auto (best you can fly)
  minerId: number | null;
  upgradeId: number | null;
  upgradeCount: number | null;
  tripOverheadMin: number;
  riskTolerance: 'low' | 'medium' | 'high';
  // Planner assumptions
  miningHoursPerWeek: number;
  mfgSlotHoursPerWeek: number; // per slot, how many hours a week you keep jobs running
  piWeeklyIskPerPlanet: number | null; // null = derive from your colonies
  alphaClone: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  hub: 'jita',
  salesTaxBasePct: 7.5,
  brokerFeeBasePct: 3.0,
  brokerFeeOverridePct: null,
  sellMode: 'instant',
  refinery: { kind: 'athanor', rig: 't1', space: 'hs', overrideBasePct: null, taxPct: 2, implantPct: 0 },
  factory: { kind: 'raitaru', meRig: 'none', space: 'hs', facilityTaxPct: 1, systemName: '', costIndexOverridePct: null },
  defaultMe: 10,
  defaultTe: 20,
  ownedBlueprintsOnly: false,
  marketSharePct: 10,
  sellThroughDays: 7,
  hullId: null,
  minerId: null,
  upgradeId: null,
  upgradeCount: null,
  tripOverheadMin: 4,
  riskTolerance: 'medium',
  miningHoursPerWeek: 10,
  mfgSlotHoursPerWeek: 40,
  piWeeklyIskPerPlanet: null,
  alphaClone: false,
};

export interface SkillLevel {
  level: number; // trained level
  sp: number; // skillpoints in skill
}
export type Skills = Record<number, SkillLevel>;

export interface Attributes {
  intelligence: number;
  memory: number;
  perception: number;
  willpower: number;
  charisma: number;
}

export interface QueueEntry {
  skillId: number;
  level: number;
  finish?: string;
}

export interface AssetStack {
  typeId: number;
  quantity: number;
  locationId: number;
  locationName?: string;
}

export interface OwnedBlueprint {
  typeId: number; // blueprint type
  me: number;
  te: number;
  runs: number; // -1 = BPO
  quantity: number;
}

export interface PlanetPin {
  pinId: number;
  typeId: number;
  schematicId?: number;
  extractor?: { productTypeId: number; cycleTime: number; qtyPerCycle: number; installTime?: string; expiryTime?: string };
  contents?: { typeId: number; amount: number }[];
}
export interface Planet {
  planetId: number;
  name: string;
  planetType: string;
  systemId: number;
  upgradeLevel: number;
  lastUpdate?: string;
  pins: PlanetPin[];
}

export interface IndustryJob {
  jobId: number;
  activityId: number;
  blueprintTypeId: number;
  productTypeId?: number;
  runs: number;
  endDate: string;
  status: string;
}

export interface CharacterData {
  id: number;
  name: string;
  isDemo: boolean;
  skills: Skills;
  totalSp?: number;
  queue: QueueEntry[];
  attributes: Attributes;
  shipTypeId: number | null;
  location: { systemId: number; stationId?: number; structureId?: number } | null;
  assets: AssetStack[];
  blueprints: OwnedBlueprint[];
  planets: Planet[];
  jobs: IndustryJob[];
  lastSync: Partial<Record<'skills' | 'assets' | 'planets' | 'blueprints' | 'location' | 'jobs', number>>;
}

export interface Quote {
  buy: number; // best (percentile) buy order price at hub
  sell: number; // best (percentile) sell order price at hub
  buyVolume: number;
  sellVolume: number;
}

export interface HistoryStats {
  avg7: number;
  avg30: number;
  vol7: number; // avg units/day over 7 days
  vol30: number; // avg units/day over 30 days
  fetchedAt: number;
}

export interface PriceBook {
  hub: HubId;
  fetchedAt: number;
  quotes: Record<number, Quote>;
  adjusted: Record<number, number>; // CCP adjusted price (for job cost EIV)
  costIndices: Record<number, number>; // systemId → manufacturing cost index (fraction)
  history: Record<number, HistoryStats>;
}

export const EMPTY_PRICES: PriceBook = { hub: 'jita', fetchedAt: 0, quotes: {}, adjusted: {}, costIndices: {}, history: {} };
