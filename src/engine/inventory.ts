import type { GameData } from '../data/gameData';
import { planFromPool, type BuildEconomics, type FactoryCtx, type PoolPlan } from './manufacturing';
import { netSale } from './pricing';
import { valueOre, type OreValuation } from './reprocess';
import type { AssetStack } from './types';

export interface InventoryReport {
  ore: OreValuation[];
  minerals: { typeId: number; qty: number; value: number }[];
  totals: {
    sellOreInstant: number;
    sellOreList: number;
    reprocessInstant: number;
    bestPerStack: number; // each stack cashed out its best way
    buildPlan: number; // reprocess everything, build the plan, sell leftovers
  };
  pool: Record<number, number>; // minerals after reprocessing all ore + minerals on hand
  plan: PoolPlan;
  recommendation: string;
  volumeM3: number;
}

/** Collapse asset stacks (optionally limited to one location) into typeId → quantity. */
export function aggregate(assets: AssetStack[], locationId: number | 'all'): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of assets) {
    if (locationId !== 'all' && a.locationId !== locationId) continue;
    m.set(a.typeId, (m.get(a.typeId) ?? 0) + a.quantity);
  }
  return m;
}

export function analyzeInventory(data: GameData, holdings: Map<number, number>, ranked: BuildEconomics[], ctx: FactoryCtx): InventoryReport {
  const mineralSet = new Set(data.minerals);
  const ore: OreValuation[] = [];
  const pool: Record<number, number> = {};
  const minerals: InventoryReport['minerals'] = [];
  let volumeM3 = 0;

  for (const [typeId, qty] of holdings) {
    const o = data.oreById.get(typeId);
    if (o) {
      const v = valueOre(data, o, qty, ctx.skills, ctx.settings, ctx);
      ore.push(v);
      volumeM3 += qty * o.vol;
      for (const [mid, q] of Object.entries(v.minerals)) pool[+mid] = (pool[+mid] ?? 0) + q;
    } else if (mineralSet.has(typeId)) {
      pool[typeId] = (pool[typeId] ?? 0) + qty;
      minerals.push({ typeId, qty, value: qty * netSale(ctx, typeId, 'instant') });
      volumeM3 += qty * (data.types.get(typeId)?.vol ?? 0.01);
    }
  }
  ore.sort((a, b) => b.sellInstant - a.sellInstant);

  const mineralsOnHand = minerals.reduce((s, m) => s + m.value, 0);
  const sellOreInstant = ore.reduce((s, v) => s + v.sellInstant, 0) + mineralsOnHand;
  const sellOreList = ore.reduce((s, v) => s + v.sellList, 0) + mineralsOnHand;
  const reprocessInstant = ore.reduce((s, v) => s + v.reprocessInstant, 0) + mineralsOnHand;
  const bestPerStack = ore.reduce((s, v) => s + Math.max(v.sellInstant, v.reprocessInstant), 0) + mineralsOnHand;

  const plan = planFromPool(data, pool, ranked, ctx);
  const buildPlan = reprocessInstant + plan.addedProfit;

  const options: [string, number][] = [
    ['Sell the ore into buy orders (instant)', sellOreInstant],
    ['List the ore as sell orders (patient — pays broker fee, takes time)', sellOreList],
    ['Reprocess and sell the minerals', reprocessInstant],
  ];
  if (plan.lines.length) {
    options.push([`Reprocess and build ${plan.lines.slice(0, 2).map((l) => `${l.runs}× ${l.econ.name}`).join(' + ')}${plan.lines.length > 2 ? ` (+${plan.lines.length - 2} more)` : ''}`, buildPlan]);
  }
  options.sort((a, b) => b[1] - a[1]);
  let recommendation: string;
  if (ore.length === 0 && minerals.length === 0) recommendation = 'No ore or minerals found in the selected location.';
  else {
    const [best, second] = options;
    recommendation = `${best[0]} — ${fmtM(best[1])}, about ${fmtM(best[1] - second[1])} more than the next option (${second[0].split(' (')[0].toLowerCase()}).`;
    if (best[1] === sellOreList && plan.lines.length && buildPlan > sellOreInstant) {
      recommendation += ` If you want ISK now, building beats an instant ore sale by ${fmtM(buildPlan - sellOreInstant)}.`;
    }
  }

  return {
    ore, minerals, pool, plan, recommendation, volumeM3,
    totals: { sellOreInstant, sellOreList, reprocessInstant, bestPerStack, buildPlan },
  };
}

function fmtM(isk: number) {
  return `${(isk / 1e6).toFixed(1)}M ISK`;
}
