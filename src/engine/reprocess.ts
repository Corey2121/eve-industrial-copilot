import type { GameData, OreInfo } from '../data/gameData';
import { netSale, type PriceCtx, buyPrice, sellPrice } from './pricing';
import { lvl, SKILL } from './skills';
import type { Settings, Skills } from './types';

const SEC_MOD = { hs: 0, ls: 0.06, ns: 0.12 };
const RIG_MOD = { none: 0, t1: 1, t2: 3 };
const STRUCT_MOD = { npc: 0, athanor: 0.02, tatara: 0.055 };

/** Facility base yield (fraction) before character skills. */
export function refineryBase(s: Settings['refinery']): number {
  if (s.overrideBasePct != null) return s.overrideBasePct / 100;
  if (s.kind === 'npc') return 0.5;
  return ((50 + RIG_MOD[s.rig]) * (1 + SEC_MOD[s.space]) * (1 + STRUCT_MOD[s.kind])) / 100;
}

/** Final reprocessing yield for an ore type (fraction of base mineral output). */
export function oreYield(ore: OreInfo, skills: Skills, settings: Settings): number {
  const r = settings.refinery;
  return (
    refineryBase(r) *
    (1 + 0.03 * lvl(skills, SKILL.REPROCESSING)) *
    (1 + 0.02 * lvl(skills, SKILL.REPROCESSING_EFFICIENCY)) *
    (1 + 0.02 * (ore.skill ? lvl(skills, ore.skill) : 0)) *
    (1 + r.implantPct / 100)
  );
}

export interface OreValuation {
  ore: OreInfo;
  units: number;
  yield: number;
  /** Minerals you'd get from reprocessing `units`. */
  minerals: Record<number, number>;
  /** Net ISK for each way of cashing out the stack. */
  sellInstant: number;
  sellList: number;
  reprocessInstant: number;
  reprocessList: number;
  /** Mineral value of the stack at 100% yield (instant sale, pre-tax) — used for break-even. */
  perfectMineralValue: number;
  /** Yield at which reprocess+sell-instant beats selling the ore instantly. */
  breakEvenYield: number | null;
  priceSource: 'own' | 'compressed' | 'none';
  best: 'sellInstant' | 'sellList' | 'reprocessInstant' | 'reprocessList';
}

/** Price per unit of ore — falls back to the compressed variant (1:1 units since 2022). */
function oreQuote(data: GameData, ctx: PriceCtx, ore: OreInfo): { typeId: number; source: OreValuation['priceSource'] } {
  if (buyPrice(ctx.prices, ore.id) > 0) return { typeId: ore.id, source: 'own' };
  const comp = ore.compressed ? null : ore.compressedId;
  if (comp && buyPrice(ctx.prices, comp) > 0) return { typeId: comp, source: 'compressed' };
  if (ore.compressed && ore.rawId && buyPrice(ctx.prices, ore.rawId) > 0) return { typeId: ore.rawId, source: 'own' };
  void data;
  return { typeId: ore.id, source: 'none' };
}

export function valueOre(data: GameData, ore: OreInfo, units: number, skills: Skills, settings: Settings, ctx: PriceCtx): OreValuation {
  const y = oreYield(ore, skills, settings);
  const batches = Math.floor(units / ore.portion);
  const minerals: Record<number, number> = {};
  let mineralInstant = 0, mineralList = 0, perfect = 0;
  for (const [mid, q] of data.reprocess.get(ore.id) ?? []) {
    const got = Math.floor(batches * q * y);
    minerals[mid] = got;
    mineralInstant += got * netSale(ctx, mid, 'instant');
    mineralList += got * netSale(ctx, mid, 'list');
    perfect += batches * q * buyPrice(ctx.prices, mid);
  }
  const tax = 1 - settings.refinery.taxPct / 100;
  const q = oreQuote(data, ctx, ore);
  const sellInstant = units * netSale(ctx, q.typeId, 'instant');
  const sellList = units * sellPrice(ctx.prices, q.typeId) * ctx.fees.keepList;
  const reprocessInstant = mineralInstant * tax;
  const reprocessList = mineralList * tax;
  // sellInstant = y * perfect * tax * keepInstant  →  y = sellInstant / (perfect * tax * keep)
  const denom = perfect * tax * ctx.fees.keepInstant;
  const breakEvenYield = denom > 0 && sellInstant > 0 ? sellInstant / denom : null;
  const options = { sellInstant, sellList, reprocessInstant, reprocessList };
  const best = (Object.keys(options) as (keyof typeof options)[]).reduce((a, b) => (options[b] > options[a] ? b : a));
  return {
    ore, units, yield: y, minerals, sellInstant, sellList, reprocessInstant, reprocessList,
    perfectMineralValue: perfect, breakEvenYield, priceSource: q.source, best,
  };
}

/** Base (uncompressed, non-variant) ores/ice/gas you could mine, one per family. */
export function baseOres(data: GameData, kinds?: OreInfo['kind'][]): OreInfo[] {
  return data.ores.filter((o) => !o.compressed && o.id === o.baseId && (!kinds || kinds.includes(o.kind)));
}
