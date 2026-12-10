import type { MiningActivity } from '../data/gameData';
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
  miningActivity: MiningActivity;
  /** You can mine your corp's moon fractures (moon ore counts toward the plan). */
  moonAccess: boolean;
  /** Where the planner's mining hours come from: your manual number, or your ESI mining ledger. */
  miningHoursSource: 'manual' | 'ledger';
  // Hauling / hub comparison
  haulIskPerM3Jump: number;
  haulAvoidLowsec: boolean;
  // Alerts
  watchlist: WatchRule[];
  notifications: { enabled: boolean; extractors: boolean; skills: boolean; jobs: boolean; watchlist: boolean; orders: boolean };
  // Planner assumptions
  miningHoursPerWeek: number;
  mfgSlotHoursPerWeek: number; // per slot, how many hours a week you keep jobs running
  bpoPaybackWeeks: number; // a blueprint you'd buy must pay for itself within this many weeks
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
  miningActivity: 'ore',
  moonAccess: false,
  miningHoursSource: 'manual',
  haulIskPerM3Jump: 3,
  haulAvoidLowsec: true,
  watchlist: [],
  notifications: { enabled: false, extractors: true, skills: true, jobs: true, watchlist: true, orders: true },
  miningHoursPerWeek: 10,
  mfgSlotHoursPerWeek: 40,
  bpoPaybackWeeks: 4,
  piWeeklyIskPerPlanet: null,
  alphaClone: false,
};

export type WatchKind = 'sellAbove' | 'buyBelow' | 'marginAbove';
export interface WatchRule {
  id: string;
  typeId: number;
  /**
   * sellAbove: alert when the hub's best buy order (what you'd get instantly) rises above `value`.
   * buyBelow: alert when the hub's lowest sell order (what you'd pay) drops below `value`.
   * marginAbove: alert when building this item makes more than `value` % margin.
   */
  kind: WatchKind;
  value: number;
  createdAt: number;
}

export interface LedgerEntry {
  date: string; // YYYY-MM-DD
  typeId: number;
  quantity: number;
  systemId: number;
}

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

export interface RemapInfo {
  bonusRemaps: number;
  /** When the yearly remap is available again (ISO), null/past = available now. */
  availableAt: string | null;
}

export interface MarketOrder {
  orderId: number;
  typeId: number;
  regionId: number;
  locationId: number;
  price: number;
  volumeTotal: number;
  volumeRemain: number;
  isBuy: boolean;
  issued: string;
  duration: number; // days
}

export interface WalletTransaction {
  id: number;
  date: string;
  typeId: number;
  quantity: number;
  unitPrice: number;
  isBuy: boolean;
  locationId: number;
  journalRefId: number;
}

export interface JournalEntry {
  id: number;
  date: string;
  refType: string;
  amount: number;
  contextId?: number;
  contextType?: string;
}

export interface WalletData {
  balance: number | null;
  transactions: WalletTransaction[];
  journal: JournalEntry[];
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
  systemId?: number;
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
  miningLedger?: LedgerEntry[];
  implants?: number[];
  remap?: RemapInfo | null;
  orders?: MarketOrder[];
  wallet?: WalletData | null;
  lastSync: Partial<Record<'skills' | 'assets' | 'planets' | 'blueprints' | 'location' | 'jobs' | 'ledger' | 'orders' | 'wallet', number>>;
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
  /** Daily average price for the last 30 trading days, oldest first. */
  series?: number[];
  fetchedAt: number;
}

export interface PriceBook {
  hub: HubId;
  fetchedAt: number;
  quotes: Record<number, Quote>;
  adjusted: Record<number, number>; // CCP adjusted price (for job cost EIV)
  costIndices: Record<number, number>; // systemId → manufacturing cost index (fraction)
  researchIndices?: Record<number, number>; // systemId → material efficiency research cost index
  history: Record<number, HistoryStats>;
}

export const EMPTY_PRICES: PriceBook = { hub: 'jita', fetchedAt: 0, quotes: {}, adjusted: {}, costIndices: {}, history: {} };
