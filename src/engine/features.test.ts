import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGameData, setGameData, type GameData } from '../data/gameData';
import { rankMiningOptions } from './activities';
import { collectAlerts } from './alerts';
import { fees } from './fees';
import { compareHubs, jumpsBetween, systemFromLocationName } from './hubs';
import { summarizeLedger } from './ledger';
import { evaluateBlueprint, type FactoryCtx } from './manufacturing';
import { bestFit, computeFit, minersFor, upgrades } from './mining';
import { resourcesForSystem, zoneFor } from './oreZones';
import { plan, type PlannerInput } from './planner';
import { baseOres } from './reprocess';
import { researchPlan } from './research';
import { SKILL, spForLevel } from './skills';
import { DEFAULT_SETTINGS, HUBS, type PriceBook, type Settings, type Skills } from './types';
import { evaluateWatch, newRule } from './watch';

let data: GameData;
const read = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/data', `${n}.json`), 'utf8'));
beforeAll(() => {
  data = buildGameData(read('meta'), read('types'), read('skills'), read('industry'), read('pi'), read('map'));
  setGameData(data);
});
const sk = (o: Record<number, number>): Skills => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { level: v, sp: spForLevel(1, v) }]));
const id = (name: string) => data.typeByName.get(name.toLowerCase())!;
const S = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...p });

function book(q: Record<number, [number, number]>, extra: Partial<PriceBook> = {}): PriceBook {
  const quotes: PriceBook['quotes'] = {};
  for (const [k, [buy, sell]] of Object.entries(q)) quotes[+k] = { buy, sell, buyVolume: 1e9, sellVolume: 1e9 };
  return { hub: 'jita', fetchedAt: Date.now(), quotes, adjusted: {}, costIndices: {}, history: {}, ...extra };
}

describe('moon ore, ice and gas data', () => {
  it('classifies base types and variants', () => {
    const moon = baseOres(data, ['moon']).map((o) => o.name);
    expect(moon).toContain('Zeolites');
    expect(moon).toContain('Monazite');
    expect(moon).not.toContain('Brimful Zeolites');
    const ice = baseOres(data, ['ice']).map((o) => o.name);
    expect(ice).toEqual(expect.arrayContaining(['Blue Ice', 'Clear Icicle', 'Glacial Mass', 'White Glaze']));
    expect(ice).not.toContain('Azure Ice'); // variant of Blue Ice
    expect(baseOres(data, ['gas']).map((o) => o.name)).toContain('Amber Mykoserocin');
    expect(data.oreById.get(id('Zeolites'))?.skill).toBe(46152);
    expect(data.oreById.get(id('Blue Ice'))?.skill).toBe(SKILL.ICE_PROCESSING);
  });

  it('every base moon ore, ice and k-space gas has a zone', () => {
    for (const o of baseOres(data, ['moon', 'ice', 'gas'])) {
      if (o.name === 'Hiemal Tricarboxyl Vapor') continue; // seasonal
      expect(zoneFor(o.family, o.groupName), o.name).toBeDefined();
    }
    expect(zoneFor('Zeolites', 'Ubiquitous Moon Asteroids')?.minSec).toBe(-1);
    expect(zoneFor('Fullerite-C320')?.risk).toBe(10);
  });

  it('puts ice in its faction space only', () => {
    expect(resourcesForSystem(0.9, false, 'Domain', ['ice'])).toContain('Clear Icicle');
    expect(resourcesForSystem(0.9, false, 'Domain', ['ice'])).not.toContain('White Glaze');
    expect(resourcesForSystem(0.9, false, 'The Forge', ['ice'])).toContain('White Glaze');
    expect(resourcesForSystem(0.2, false, 'Derelik', ['ice'])).toContain('Glare Crust');
  });
});

describe('ice & gas fits', () => {
  it('Endurance fits ice mining lasers; barges fit ice harvesters', () => {
    const endurance = data.hulls.find((h) => h.name === 'Endurance')!;
    const venture = data.hulls.find((h) => h.name === 'Venture')!;
    expect(minersFor(data, endurance, 'ice').map((m) => m.name)).toContain('Ice Mining Laser I');
    expect(minersFor(data, venture, 'ice')).toHaveLength(0);
    const hulk = data.hulls.find((h) => h.name === 'Hulk')!;
    expect(minersFor(data, hulk, 'ice').map((m) => m.name)).toContain('Ice Harvester II');
  });

  it('applies ice duration bonuses multiplicatively', () => {
    const hulk = data.hulls.find((h) => h.name === 'Hulk')!;
    const ih2 = minersFor(data, hulk, 'ice').find((m) => m.name === 'Ice Harvester II')!;
    const up2 = upgrades(data, 'ice').find((u) => u.name === 'Ice Harvester Upgrade II')!;
    const skills = sk({ [SKILL.EXHUMERS]: 5, [SKILL.MINING_BARGE]: 5, [SKILL.ICE_HARVESTING]: 5 });
    const f = computeFit(hulk, ih2, up2, 3, skills, 0);
    // 200s × role 0.7 × barge (1−0.15) × exhumer (1−0.20) × ice harvesting (1−0.25) × 0.91³
    expect(f.cycleSec).toBeCloseTo(200 * 0.7 * 0.85 * 0.8 * 0.75 * 0.91 ** 3, 3);
    expect(f.m3PerCycle).toBe(2000); // two harvesters, one 1,000 m³ block each
  });

  it('Venture gets its gas yield bonus and one scoop per skill level', () => {
    const venture = data.hulls.find((h) => h.name === 'Venture')!;
    const scoop = minersFor(data, venture, 'gas').find((m) => m.name === 'Gas Cloud Scoop I')!;
    const one = computeFit(venture, scoop, null, 0, sk({ [SKILL.MINING_FRIGATE]: 1, [SKILL.GAS_CLOUD_HARVESTING]: 1 }), 0);
    const two = computeFit(venture, scoop, null, 0, sk({ [SKILL.MINING_FRIGATE]: 1, [SKILL.GAS_CLOUD_HARVESTING]: 2 }), 0);
    expect(one.minerCount).toBe(1);
    expect(two.minerCount).toBe(2);
    expect(one.m3PerCycle).toBeCloseTo(20); // 10 m³ × 2 (role bonus)
    expect(one.cycleSec).toBeCloseTo(30 * 0.95);
  });

  it('ranks ice when it pays more than ore, and the planner follows', () => {
    const skills = sk({ [SKILL.MINING]: 4, 3327: 3, [SKILL.MINING_FRIGATE]: 5, [SKILL.EXPEDITION_FRIGATES]: 1, [SKILL.ICE_HARVESTING]: 1, 3402: 4, [SKILL.ASTROGEOLOGY]: 1 });
    expect(bestFit(data, skills, 4, undefined, 'ice')?.hull.name).toBe('Endurance');
    const prices = book({ [id('Blue Ice')]: [2_000_000, 2_100_000], [id('Veldspar')]: [10, 11] });
    const opts = rankMiningOptions(data, skills, S({ riskTolerance: 'low' }), { prices, fees: fees(S(), skills) });
    expect(opts[0].activity).toBe('ice');
    const p = plan({
      data, skills, attrs: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 }, queue: [],
      settings: S({ riskTolerance: 'low', mfgSlotHoursPerWeek: 0 }), prices, owned: new Map(), costIndex: 0.02,
      piWeeklyPerPlanetMeasured: null, planetsActive: 0,
    } satisfies PlannerInput);
    expect(p.now.bestOre?.activity).toBe('ice');
    expect(p.steps.some((s) => s.steps.some(([sid]) => sid === SKILL.ICE_HARVESTING))).toBe(true);
  });

  it('only counts moon ore in the plan when you have access', () => {
    const skills = sk({ [SKILL.MINING]: 4, 3327: 3, [SKILL.MINING_FRIGATE]: 3 });
    const prices = book({ [id('Zeolites')]: [50_000, 52_000], [id('Veldspar')]: [10, 11] });
    const base: PlannerInput = {
      data, skills, attrs: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 }, queue: [],
      settings: S({ mfgSlotHoursPerWeek: 0 }), prices, owned: new Map(), costIndex: 0.02, piWeeklyPerPlanetMeasured: null, planetsActive: 0,
    };
    expect(plan(base).now.bestOre?.activity).toBe('ore');
    expect(plan({ ...base, settings: S({ mfgSlotHoursPerWeek: 0, moonAccess: true }) }).now.bestOre?.activity).toBe('moon');
  });
});

describe('mining ledger', () => {
  it('summarises volume, value and implied hours, and suggests a better ore', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const amarr = data.map.ids[data.map.indexByName.get('amarr')!];
    const entries = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((d) => ({
      date: new Date(now - d * 86400e3).toISOString().slice(0, 10), typeId: 1230, quantity: 10_000, systemId: amarr, // 1,000 m³/day
    }));
    const kern = { ...baseOres(data, ['asteroid']).find((o) => o.name === 'Kernite')! };
    const s = summarizeLedger(data, entries, {
      valuePerUnit: (o) => (o.id === 1230 ? 10 : 0), // 100 ISK/m³
      m3PerHour: () => 500,
      options: [{ activity: 'ore', ore: kern, zone: zoneFor('Kernite')!, iskPerM3: 200, how: 'sell', fit: null, iskPerHour: 100_000, unitsPerHour: 0, withinRisk: true }],
    }, now);
    expect(s.totalM3).toBeCloseTo(14_000);
    expect(s.totalIsk).toBeCloseTo(1_400_000);
    expect(s.activeDays).toBe(14);
    expect(s.hoursPerWeek).toBeCloseTo((14_000 / 500) / 2, 0); // 2 weeks of entries
    expect(s.suggestion?.to.ore.name).toBe('Kernite');
    expect(s.suggestion?.gainPct).toBeCloseTo(100);
    expect(s.bySystem[0].name).toBe('Amarr');
  });

  it('planner uses ledger hours when asked', () => {
    const skills = sk({ [SKILL.MINING]: 3, [SKILL.MINING_FRIGATE]: 1 });
    const prices = book({ [id('Veldspar')]: [20, 21] });
    const inp: PlannerInput = {
      data, skills, attrs: { intelligence: 20, memory: 20, perception: 20, willpower: 20, charisma: 19 }, queue: [],
      settings: S({ mfgSlotHoursPerWeek: 0, miningHoursPerWeek: 10 }), prices, owned: new Map(), costIndex: 0.02,
      piWeeklyPerPlanetMeasured: null, planetsActive: 0, ledgerHoursPerWeek: 5,
    };
    const manual = plan(inp).now.mining;
    const ledger = plan({ ...inp, settings: S({ mfgSlotHoursPerWeek: 0, miningHoursPerWeek: 10, miningHoursSource: 'ledger' }) }).now.mining;
    expect(ledger).toBeCloseTo(manual / 2);
  });
});

describe('watchlist & alerts', () => {
  it('triggers price and margin rules', () => {
    const prices = book({ 34: [5, 6] });
    const rules = [newRule(34, 'sellAbove', 4), newRule(34, 'buyBelow', 5), newRule(587, 'marginAbove', 20)];
    const st = evaluateWatch(rules, prices, (t) => (t === 587 ? 25 : null));
    expect(st.map((s) => s.triggered)).toEqual([true, false, true]);
  });

  it('collects extractor, skill, job and watch alerts with stable keys', () => {
    const now = Date.now();
    const ch = {
      planets: [{ planetId: 1, name: 'P', planetType: 'barren', systemId: 1, upgradeLevel: 1, pins: [
        { pinId: 1, typeId: 0, extractor: { productTypeId: 2267, cycleTime: 1800, qtyPerCycle: 1, expiryTime: new Date(now - 1000).toISOString() } },
        { pinId: 2, typeId: 0, extractor: { productTypeId: 2267, cycleTime: 1800, qtyPerCycle: 1, expiryTime: new Date(now + 3600e3).toISOString() } },
        { pinId: 3, typeId: 0, extractor: { productTypeId: 2267, cycleTime: 1800, qtyPerCycle: 1, expiryTime: new Date(now + 10 * 3600e3).toISOString() } },
      ] }],
      queue: [{ skillId: SKILL.MINING, level: 4, finish: new Date(now - 1).toISOString() }],
      jobs: [{ jobId: 9, activityId: 1, blueprintTypeId: 1, runs: 2, endDate: new Date(now - 1).toISOString(), status: 'active' }],
    };
    const watch = evaluateWatch([newRule(34, 'sellAbove', 1)], book({ 34: [5, 6] }), () => null);
    const a = collectAlerts(data, ch, watch, S(), now);
    expect(a.map((x) => x.kind).sort()).toEqual(['extractors', 'extractors', 'jobs', 'skills', 'watchlist']);
    expect(collectAlerts(data, ch, watch, S({ notifications: { ...S().notifications, extractors: false } }), now).some((x) => x.kind === 'extractors')).toBe(false);
  });
});

describe('hub comparison', () => {
  it('finds routes and subtracts haul cost', () => {
    const amarr = HUBS.amarr.systemId;
    const r = jumpsBetween(data, amarr, HUBS.jita.systemId, true)!;
    expect(r.jumps).toBeGreaterThan(30);
    expect(r.highsecOnly).toBe(true);
    const anyRoute = jumpsBetween(data, amarr, HUBS.jita.systemId, false)!;
    expect(anyRoute.jumps).toBeLessThanOrEqual(r.jumps);
    expect(systemFromLocationName(data, 'Amarr VIII (Oris) - Emperor Family Academy')).toBe(amarr);
    expect(systemFromLocationName(data, 'Jita IV - Moon 4 - Caldari Navy Assembly Plant')).toBe(HUBS.jita.systemId);

    const f = fees(S(), {});
    const q = { [34]: { buy: 5, sell: 6, buyVolume: 1, sellVolume: 1 } };
    const rows = compareHubs(data, [{ typeId: 34, qty: 1_000_000 }], { amarr: q, jita: { [34]: { buy: 6, sell: 7, buyVolume: 1, sellVolume: 1 } } }, amarr, S({ haulIskPerM3Jump: 10 }), f);
    const jita = rows.find((x) => x.hub === 'jita')!, am = rows.find((x) => x.hub === 'amarr')!;
    expect(am.haulCost).toBe(0);
    expect(jita.haulCost).toBeCloseTo(1_000_000 * 0.01 * 10 * r.jumps);
    expect(jita.netInstant).toBeCloseTo(6_000_000 * f.keepInstant - jita.haulCost);
  });
});

describe('ME research payback', () => {
  it('costs more time per level and pays back from material savings', () => {
    const bp = data.blueprints.find((b) => data.types.get(b.product)?.name === 'Hobgoblin I')!;
    const prices = book({ 34: [4, 4.2], 35: [15, 16], 36: [50, 52], [bp.product]: [9000, 12000] }, { adjusted: { 34: 4, 35: 15, 36: 50, [bp.product]: 10000 } });
    const settings = S();
    const skills = sk({ [SKILL.METALLURGY]: 2 });
    const ctx: FactoryCtx = { prices, fees: fees(settings, skills), settings, skills, costIndex: 0.02, owned: new Map() };
    const econ = evaluateBlueprint(data, bp, ctx);
    const plan = researchPlan(data, econ, settings, skills, prices, 0.02, 20);
    expect(plan.canResearch).toBe(true);
    expect(plan.steps).toHaveLength(10);
    expect(plan.steps[1].seconds / plan.steps[0].seconds).toBeCloseTo(2.38, 2);
    expect(plan.steps[0].seconds).toBeCloseTo(bp.meTime! * 0.9 * 0.85, 3); // Metallurgy II, Raitaru
    expect(plan.steps[9].savingPerRun).toBeGreaterThan(plan.steps[0].savingPerRun);
    expect(plan.steps[9].paybackRuns).toBeGreaterThan(0);

    const bpc = researchPlan(data, { ...econ, owned: { typeId: bp.bp, me: 10, te: 20, runs: 5, quantity: 1 } }, settings, skills, prices, 0.02, 20);
    expect(bpc.canResearch).toBe(false);
  });
});
