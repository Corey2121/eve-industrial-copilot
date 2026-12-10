// Realized results from your wallet: what you actually sold, for how much, after fees,
// compared with what the app would value it at today.

import type { GameData } from '../data/gameData';
import { evaluateBlueprint, type FactoryCtx } from './manufacturing';
import { buyPrice } from './pricing';
import { valueOre } from './reprocess';
import type { WalletData } from './types';

const DAY = 86400e3;

export type ItemKind = 'ore' | 'mineral' | 'product' | 'pi' | 'other';

export interface RealizedItem {
  typeId: number;
  name: string;
  kind: ItemKind;
  soldQty: number;
  gross: number;
  salesTax: number;
  /** Your share of broker fees (allocated by sell revenue). */
  brokerShare: number;
  net: number;
  avgNetPrice: number;
  boughtQty: number;
  spent: number;
  /** What the same quantity would fetch instantly today (net of fees). */
  instantToday: number;
  /** Ore only: value if it had been reprocessed and the minerals sold (today's prices, your yield). */
  reprocessToday: number | null;
  /** Products only: today's material + job cost of what you sold, and the resulting profit. */
  buildCost: number | null;
  profit: number | null;
  marginPct: number | null;
}

export interface CashFlow { label: string; amount: number }

export interface WalletReport {
  days: number;
  balance: number | null;
  items: RealizedItem[];
  totals: { sold: number; bought: number; salesTax: number; brokerFees: number; industryFees: number; piTaxes: number };
  flows: CashFlow[];
  insights: string[];
}

const FLOW_LABEL: Record<string, string> = {
  market_transaction: 'Market sales & purchases', transaction_tax: 'Sales tax', brokers_fee: 'Broker fees',
  industry_job_tax: 'Industry job fees', planetary_import_tax: 'PI import tax', planetary_export_tax: 'PI export tax',
  bounty_prizes: 'Bounties', ess_escrow_transfer: 'ESS payouts', contract_price: 'Contracts', contract_reward: 'Contracts',
  player_donation: 'Donations', corporation_account_withdrawal: 'Corp transfers', agent_mission_reward: 'Missions',
  agent_mission_time_bonus_reward: 'Missions', reprocessing_tax: 'Reprocessing tax', structure_gate_jump: 'Jump gate fees',
};

export function walletReport(data: GameData, wallet: WalletData, ctx: FactoryCtx, now = Date.now(), days = 30): WalletReport {
  const since = now - days * DAY;
  const tx = wallet.transactions.filter((t) => Date.parse(t.date) >= since);
  const journal = wallet.journal.filter((e) => Date.parse(e.date) >= since);
  const mineralSet = new Set(data.minerals);
  const byProduct = new Map(data.blueprints.map((b) => [b.product, b]));
  const kindOf = (id: number): ItemKind =>
    data.oreById.has(id) ? 'ore' : mineralSet.has(id) ? 'mineral' : byProduct.has(id) ? 'product' : data.pi.tier.has(id) ? 'pi' : 'other';

  // Sales tax entries point at the market transaction they were charged on.
  const taxByTx = new Map<number, number>();
  for (const e of journal) if (e.refType === 'transaction_tax' && e.contextId) taxByTx.set(e.contextId, (taxByTx.get(e.contextId) ?? 0) - e.amount);
  const brokerTotal = -journal.filter((e) => e.refType === 'brokers_fee').reduce((s, e) => s + e.amount, 0);

  const items = new Map<number, RealizedItem>();
  for (const t of tx) {
    const it = items.get(t.typeId) ?? {
      typeId: t.typeId, name: data.types.get(t.typeId)?.name ?? `Type #${t.typeId}`, kind: kindOf(t.typeId),
      soldQty: 0, gross: 0, salesTax: 0, brokerShare: 0, net: 0, avgNetPrice: 0, boughtQty: 0, spent: 0,
      instantToday: 0, reprocessToday: null, buildCost: null, profit: null, marginPct: null,
    };
    if (t.isBuy) { it.boughtQty += t.quantity; it.spent += t.quantity * t.unitPrice; }
    else { it.soldQty += t.quantity; it.gross += t.quantity * t.unitPrice; it.salesTax += taxByTx.get(t.id) ?? 0; }
    items.set(t.typeId, it);
  }
  const sold = [...items.values()].reduce((s, i) => s + i.gross, 0);
  for (const it of items.values()) {
    it.brokerShare = sold > 0 ? (brokerTotal * it.gross) / sold : 0;
    it.net = it.gross - it.salesTax - it.brokerShare;
    it.avgNetPrice = it.soldQty ? it.net / it.soldQty : 0;
    if (!it.soldQty) continue;
    it.instantToday = it.soldQty * buyPrice(ctx.prices, it.typeId) * ctx.fees.keepInstant;
    const ore = data.oreById.get(it.typeId);
    if (ore && data.reprocess.get(ore.id)?.length) it.reprocessToday = valueOre(data, ore, it.soldQty, ctx.skills, ctx.settings, ctx).reprocessInstant;
    const bp = byProduct.get(it.typeId);
    if (bp) {
      const e = evaluateBlueprint(data, bp, ctx);
      const perUnit = (e.materialCost + e.jobCost) / bp.qty;
      if (perUnit > 0) {
        it.buildCost = perUnit * it.soldQty;
        it.profit = it.net - it.buildCost;
        it.marginPct = (it.profit / it.buildCost) * 100;
      }
    }
  }

  const sum = (types: string[]) => -journal.filter((e) => types.includes(e.refType)).reduce((s, e) => s + e.amount, 0);
  const flowsMap = new Map<string, number>();
  for (const e of journal) {
    const label = FLOW_LABEL[e.refType] ?? 'Other';
    flowsMap.set(label, (flowsMap.get(label) ?? 0) + e.amount);
  }
  const flows = [...flowsMap.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  const list = [...items.values()].sort((a, b) => b.net - a.net);
  const insights: string[] = [];
  const fmt = (v: number) => `${(v / 1e6).toFixed(1)}M`;
  const oreLeft = list.filter((i) => i.reprocessToday != null && i.reprocessToday > i.net * 1.05);
  if (oreLeft.length) {
    const gain = oreLeft.reduce((s, i) => s + (i.reprocessToday! - i.net), 0);
    insights.push(`Reprocessing ${oreLeft.slice(0, 3).map((i) => i.name).join(', ')} instead of selling would be worth ~${fmt(gain)} more at today's prices and your yield.`);
  }
  const losers = list.filter((i) => i.profit != null && i.profit < 0);
  if (losers.length) insights.push(`${losers.slice(0, 3).map((i) => i.name).join(', ')} sold below today's build cost — check before building more.`);
  const winners = list.filter((i) => i.profit != null && i.profit > 0).sort((a, b) => b.profit! - a.profit!);
  if (winners.length) insights.push(`Best builds by realized profit: ${winners.slice(0, 3).map((i) => `${i.name} (+${fmt(i.profit!)})`).join(', ')}.`);
  const listedWell = list.filter((i) => i.soldQty && i.instantToday > 0 && i.net > i.instantToday * 1.05);
  if (listedWell.length) insights.push(`Listing paid off on ${listedWell.slice(0, 3).map((i) => i.name).join(', ')}: ${fmt(listedWell.reduce((s, i) => s + i.net - i.instantToday, 0))} more than selling instantly today.`);

  return {
    days, balance: wallet.balance, items: list,
    totals: {
      sold, bought: list.reduce((s, i) => s + i.spent, 0), salesTax: sum(['transaction_tax']), brokerFees: brokerTotal,
      industryFees: sum(['industry_job_tax']), piTaxes: sum(['planetary_import_tax', 'planetary_export_tax']),
    },
    flows, insights,
  };
}
