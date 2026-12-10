import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGameData, setGameData, type GameData } from '../data/gameData';
import { buildDemoWallet } from '../store/demo';
import { fees } from './fees';
import type { FactoryCtx } from './manufacturing';
import { assessOrder, priceTick } from './orders';
import { attributeAdvice, baseAttributes, combinePlan, exportPlan } from './skillplan';
import { SKILL, spForLevel } from './skills';
import { DEFAULT_SETTINGS, type MarketOrder, type PriceBook, type Skills } from './types';
import { walletReport } from './wallet';

let data: GameData;
const read = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/data', `${n}.json`), 'utf8'));
beforeAll(() => {
  data = buildGameData(read('meta'), read('types'), read('skills'), read('industry'), read('pi'), read('map'));
  setGameData(data);
});
const sk = (o: Record<number, number>): Skills => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { level: v, sp: spForLevel(1, v) }]));

describe('market orders', () => {
  it('uses EVE price steps (4 significant digits)', () => {
    expect(priceTick(1234.56)).toBe(1);
    expect(priceTick(15_430_000)).toBe(10_000);
    expect(priceTick(3.27)).toBeCloseTo(0.01);
  });

  it('flags undercut sell orders at the same station only', () => {
    const order: MarketOrder = { orderId: 1, typeId: 34, regionId: 1, locationId: 100, price: 5.2, volumeTotal: 10, volumeRemain: 10, isBuy: false, issued: new Date().toISOString(), duration: 30 };
    const book = [
      { order_id: 1, price: 5.2, is_buy_order: false, location_id: 100, volume_remain: 10 },
      { order_id: 2, price: 5.1, is_buy_order: false, location_id: 100, volume_remain: 5 },
      { order_id: 3, price: 4.0, is_buy_order: false, location_id: 999, volume_remain: 5 }, // other station
      { order_id: 4, price: 6.0, is_buy_order: true, location_id: 100, volume_remain: 5 }, // other side
    ];
    const st = assessOrder(order, book);
    expect(st.undercut).toBe(true);
    expect(st.competitor).toBe(5.1);
    expect(st.rank).toBe(2);
    expect(st.suggested).toBeCloseTo(5.09);
    expect(assessOrder({ ...order, price: 5.0 }, book).undercut).toBe(false);
  });

  it('flags outbid buy orders', () => {
    const order: MarketOrder = { orderId: 9, typeId: 34, regionId: 1, locationId: 100, price: 4.5, volumeTotal: 10, volumeRemain: 10, isBuy: true, issued: new Date().toISOString(), duration: 30 };
    const st = assessOrder(order, [{ order_id: 5, price: 4.6, is_buy_order: true, location_id: 100, volume_remain: 1 }]);
    expect(st.undercut).toBe(true);
    expect(st.suggested).toBeCloseTo(4.61);
  });
});

describe('wallet report', () => {
  it('matches sales tax, shares broker fees and values builds', () => {
    const now = Date.now();
    const wallet = buildDemoWallet(data, now);
    const quotes: PriceBook['quotes'] = { 34: { buy: 4, sell: 4.2, buyVolume: 1, sellVolume: 1 }, 35: { buy: 15, sell: 16, buyVolume: 1, sellVolume: 1 } };
    const prices: PriceBook = { hub: 'jita', fetchedAt: now, quotes, adjusted: {}, costIndices: {}, history: {} };
    const settings = DEFAULT_SETTINGS;
    const skills = sk({});
    const ctx: FactoryCtx = { prices, fees: fees(settings, skills), settings, skills, costIndex: 0.02, owned: new Map() };
    const r = walletReport(data, wallet, ctx, now);
    const trit = r.items.find((i) => i.name === 'Tritanium')!;
    expect(trit.kind).toBe('mineral');
    expect(trit.salesTax).toBeCloseTo(trit.gross * 0.0668, 0);
    expect(r.totals.brokerFees).toBeCloseTo(1_250_000);
    expect(r.items.reduce((s, i) => s + i.brokerShare, 0)).toBeCloseTo(1_250_000);
    expect(r.items.find((i) => i.name === 'Pyerite')!.boughtQty).toBeGreaterThan(0);
    expect(r.items.find((i) => i.name === 'Hobgoblin I')!.buildCost).toBeGreaterThan(0);
    expect(r.items.find((i) => i.name === 'Compressed Kernite')!.reprocessToday).not.toBeNull();
    expect(r.totals.industryFees).toBeCloseTo(840_000);
  });
});

describe('skill plan export & attributes', () => {
  it('combines plan items without repeats and exports EVE text', () => {
    const steps = combinePlan([[[SKILL.MINING, 4]], [[SKILL.MINING, 4], [SKILL.MINING, 5]], [[SKILL.INDUSTRY, 1]]]);
    expect(steps).toEqual([[SKILL.MINING, 4], [SKILL.MINING, 5], [SKILL.INDUSTRY, 1]]);
    expect(exportPlan(data, steps)).toBe('Mining 4\nMining 5\nIndustry 1');
    expect(exportPlan(data, steps, true).split('\n')[1]).toBe('Mining V');
  });

  it('separates implants from ESI attributes', () => {
    const ocular3 = data.typeByName.get('ocular filter - basic')!;
    const eff = { perception: 23, memory: 20, willpower: 20, intelligence: 20, charisma: 19 }; // includes +3 perception
    const { base } = baseAttributes(eff, { perception: 3 });
    expect(base.perception).toBe(20);
    expect(Object.values(base).reduce((a, b) => a + b, 0)).toBe(99);
    expect(data.implantById.get(ocular3)?.bonus.perception).toBe(3);
  });

  it('suggests a remap toward the plan’s attributes', () => {
    // Industry skills are Memory/Intelligence; an all-Charisma character should want a remap
    const attrs = { perception: 17, memory: 17, willpower: 17, intelligence: 17, charisma: 31 };
    const steps = combinePlan([[[SKILL.INDUSTRY, 5], [SKILL.MASS_PRODUCTION, 5], [SKILL.ADVANCED_INDUSTRY, 5]]]);
    const ocular = data.typeByName.get('cybernetic subprocessor - basic')!;
    const a = attributeAdvice(data, sk({ [SKILL.INDUSTRY]: 0 }), attrs, [], steps, (id) => (id === ocular ? 1e6 : 5e6));
    expect(a.remap).not.toBeNull();
    expect(a.remap!.base.intelligence + a.remap!.base.memory).toBe(48); // 27 + 21: all 14 points into the plan's pair
    expect(a.remap!.saved).toBeGreaterThan(86400);
    expect(a.implants[0].attr === 'intelligence' || a.implants[0].attr === 'memory').toBe(true);
  });
});
