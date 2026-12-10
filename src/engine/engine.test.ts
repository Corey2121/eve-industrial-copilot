import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGameData, setGameData, type GameData } from '../data/gameData';
import { fees } from './fees';
import { analyzeInventory } from './inventory';
import { evaluateBlueprint, materialQty, paybackWeeks, rankBuilds, type FactoryCtx } from './manufacturing';
import { bestFit, computeFit, minersFor } from './mining';
import { plan, weeklyModel, type PlannerInput } from './planner';
import { oreYield, refineryBase, valueOre } from './reprocess';
import { missingSteps, SKILL, spForLevel, stepLabel } from './skills';
import { scanSystems } from './systems';
import { DEFAULT_SETTINGS, type PriceBook, type Skills } from './types';

let data: GameData;
const read = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/data', `${n}.json`), 'utf8'));

beforeAll(() => {
  data = buildGameData(read('meta'), read('types'), read('skills'), read('industry'), read('pi'), read('map'));
  setGameData(data);
});

const sk = (o: Record<number, number>): Skills => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { level: v, sp: spForLevel(1, v) }]));

function prices(): PriceBook {
  const quotes: PriceBook['quotes'] = {};
  const mineral: Record<number, number> = { 34: 4, 35: 15, 36: 50, 37: 150, 38: 600, 39: 2000, 40: 3000 };
  for (const [id, p] of Object.entries(mineral)) quotes[+id] = { buy: p, sell: p * 1.05, buyVolume: 1e9, sellVolume: 1e9 };
  // Compressed ore priced like a refiner at 85% would pay
  for (const o of data.ores.filter((o) => o.compressed)) {
    const v = (data.reprocess.get(o.id) ?? []).reduce((s, [m, q]) => s + (q / o.portion) * (mineral[m] ?? 0), 0) * 0.85;
    if (v) quotes[o.id] = { buy: v, sell: v * 1.05, buyVolume: 1e6, sellVolume: 1e6 };
  }
  const hob = data.blueprints.find((b) => data.types.get(b.product)?.name === 'Hobgoblin I')!;
  quotes[hob.product] = { buy: 9000, sell: 12000, buyVolume: 1000, sellVolume: 1000 };
  return { hub: 'jita', fetchedAt: Date.now(), quotes, adjusted: {}, costIndices: {}, history: { [hob.product]: { avg7: 12000, avg30: 11500, vol7: 500, vol30: 400, fetchedAt: 0 } } };
}

describe('static data', () => {
  it('has the IDs the old app got wrong', () => {
    expect(data.types.get(89240)?.name).toBe('Pioneer');
    expect(data.types.get(482)?.name).toBe('Miner II');
    expect(data.skills.get(60377)?.name).toBe('Simple Ore Processing');
    expect(data.oreById.get(1230)?.skill).toBe(60377);
    expect(data.oreById.get(1230)?.compressedId).toBe(62516);
  });
});

describe('skills', () => {
  it('expands prerequisites in order', () => {
    const steps = missingSteps(data, sk({ [SKILL.MINING]: 4, 3327: 1 }), [[SKILL.MINING_BARGE, 1]]);
    const labels = steps.map((s) => stepLabel(data, s));
    expect(labels).toContain('Astrogeology III');
    expect(labels).toContain('Industry V');
    expect(labels.at(-1)).toBe('Mining Barge I');
    expect(labels.indexOf('Science IV')).toBeLessThan(labels.indexOf('Astrogeology I'));
  });
  it('computes SP per level', () => {
    expect(spForLevel(1, 5)).toBe(256000);
    expect(spForLevel(1, 4)).toBe(45255);
  });
});

describe('mining', () => {
  it('Pioneer with Miner I and basic skills', () => {
    const hull = data.hullById.get(89240)!;
    const miner = minersFor(data, hull).find((m) => m.name === 'Miner I')!;
    const f = computeFit(hull, miner, null, 0, sk({ [SKILL.MINING]: 3, [SKILL.MINING_DESTROYER]: 1 }), 4);
    expect(f.minerCount).toBe(3);
    expect(f.m3PerHour).toBeGreaterThan(5000);
    expect(f.m3PerHour).toBeLessThan(20000);
  });
  it('barge beats frigate once you can fly it', () => {
    const base = { [SKILL.MINING]: 4, [SKILL.ASTROGEOLOGY]: 3, [SKILL.MINING_FRIGATE]: 3, [SKILL.INDUSTRY]: 5, 3327: 1, 3402: 4 };
    const before = bestFit(data, sk(base), 4)!;
    const after = bestFit(data, sk({ ...base, [SKILL.MINING_BARGE]: 1 }), 4)!;
    expect(after.hull.group).toBe('Mining Barge');
    expect(after.effectiveM3PerHour).toBeGreaterThan(before.effectiveM3PerHour);
  });
});

describe('reprocessing', () => {
  it('max-skill null-sec Tatara with T2 rig ≈ 90.6%', () => {
    const s = { ...DEFAULT_SETTINGS, refinery: { kind: 'tatara' as const, rig: 't2' as const, space: 'ns' as const, overrideBasePct: null, taxPct: 0, implantPct: 4 } };
    const y = oreYield(data.oreById.get(1230)!, sk({ [SKILL.REPROCESSING]: 5, [SKILL.REPROCESSING_EFFICIENCY]: 5, 60377: 5 }), s);
    expect(y).toBeCloseTo(0.906, 2);
  });
  it('NPC station is 50%', () => expect(refineryBase({ ...DEFAULT_SETTINGS.refinery, kind: 'npc' })).toBe(0.5));
  it('low yield → selling compressed wins; break-even reported', () => {
    const p = prices();
    const s = DEFAULT_SETTINGS;
    const skills = sk({ [SKILL.REPROCESSING]: 2 });
    const v = valueOre(data, data.oreById.get(62528)!, 10000, skills, s, { prices: p, fees: fees(s, skills) });
    expect(v.sellInstant).toBeGreaterThan(v.reprocessInstant);
    expect(v.breakEvenYield).toBeGreaterThan(0.8);
    expect(v.breakEvenYield).toBeLessThan(0.95);
  });
});

describe('manufacturing', () => {
  it('material rounding: at least 1 per run', () => {
    expect(materialQty(1, 10, 0.9)).toBe(10);
    expect(materialQty(509, 1, 0.9)).toBe(459);
  });
  it('builds a plan from a mineral pool', () => {
    const p = prices();
    const skills = sk({ [SKILL.INDUSTRY]: 5, [SKILL.MASS_PRODUCTION]: 2, 3436: 1 });
    const ctx: FactoryCtx = { prices: p, fees: fees(DEFAULT_SETTINGS, skills), settings: DEFAULT_SETTINGS, skills, costIndex: 0.02, owned: new Map() };
    const ranked = rankBuilds(data, ctx, { mineralsOnly: true, ownedOnly: false, category: 'all', search: '' });
    expect(ranked[0].name).toBe('Hobgoblin I');
    const rep = analyzeInventory(data, new Map([[62516, 1_000_000], [62528, 200_000], [62524, 100_000], [62536, 50_000], [62548, 50_000]]), ranked, ctx);
    expect(rep.plan.lines[0]?.econ.name).toBe('Hobgoblin I');
    expect(rep.plan.lines[0].runs).toBeLessThanOrEqual(Math.floor((400 * 7 * 10) / 100));
    expect(rep.totals.buildPlan).toBeGreaterThan(rep.totals.reprocessInstant);
  });
});

describe('planner', () => {
  it('re-plans after a goal is trained', () => {
    const base = { [SKILL.MINING]: 3, [SKILL.MINING_FRIGATE]: 1, [SKILL.INDUSTRY]: 1, [SKILL.REPROCESSING]: 1 };
    const inp = (skills: Skills): PlannerInput => ({
      data, skills, attrs: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 }, queue: [],
      settings: DEFAULT_SETTINGS, prices: prices(), owned: new Map(), costIndex: 0.02, piWeeklyPerPlanetMeasured: null, planetsActive: 0,
    });
    const first = plan(inp(sk(base)));
    expect(first.steps.length).toBeGreaterThan(3);
    expect(first.steps.some((s) => s.title.startsWith('Mining → IV'))).toBe(true);
    const second = plan(inp(sk({ ...base, [SKILL.MINING]: 4 })));
    expect(second.steps.some((s) => s.title.startsWith('Mining → IV'))).toBe(false);
    expect(second.steps.some((s) => s.title.startsWith('Mining → V'))).toBe(true);
    expect(second.now.total).toBeGreaterThan(first.now.total);
  });
});

describe('blueprint payback', () => {
  it("charges a blueprint you'd have to buy, but not one you own", () => {
    const hob = data.blueprints.find((b) => data.types.get(b.product)?.name === 'Hobgoblin I')!;
    const skills = sk({ [SKILL.INDUSTRY]: 5, [SKILL.MASS_PRODUCTION]: 4, 3436: 5, 3437: 5 });
    const inp = (payback: number, owned = new Map()): PlannerInput => ({
      data, skills, attrs: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 }, queue: [],
      settings: { ...DEFAULT_SETTINGS, bpoPaybackWeeks: payback }, prices: prices(), owned, costIndex: 0.02, piWeeklyPerPlanetMeasured: null, planetsActive: 0,
    });
    const own = new Map([[hob.bp, { typeId: hob.bp, me: 10, te: 20, runs: -1, quantity: 1 }]]);
    const owned = weeklyModel(inp(1, own), skills).manufacturing;
    const slow = weeklyModel(inp(52), skills).manufacturing;
    const fast = weeklyModel(inp(1), skills).manufacturing;
    expect(owned).toBeGreaterThan(0);
    expect(weeklyModel(inp(52, own), skills).manufacturing).toBeCloseTo(owned); // owning it: payback window is irrelevant
    expect(slow).toBeLessThan(owned);
    expect(fast).toBeLessThan(slow);

    const ctx: FactoryCtx = { prices: prices(), fees: fees(DEFAULT_SETTINGS, skills), settings: DEFAULT_SETTINGS, skills, costIndex: 0.02, owned: new Map() };
    const e = evaluateBlueprint(data, hob, ctx);
    expect(e.bpoCost).toBeGreaterThan(0);
    expect(paybackWeeks(e, ctx)).toBeGreaterThan(0);
    expect(paybackWeeks(evaluateBlueprint(data, hob, { ...ctx, owned: own }), ctx)).toBeNull();
  });
});

describe('system finder', () => {
  it('finds border 0.5 systems by real gate adjacency', () => {
    const origin = data.map.indexByName.get('amarr')!;
    const rows = scanSystems(data, origin, 6, null);
    expect(rows.find((r) => r.name === 'Amarr')?.jumps).toBe(0);
    for (const r of rows.filter((r) => r.borderHighsec)) {
      expect(data.map.adj[r.index].some((n) => data.map.sec[n] < 0.45)).toBe(true);
    }
  });
});
