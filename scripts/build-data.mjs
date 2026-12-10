#!/usr/bin/env node
// Generates the static game data the app uses (public/data/*.json) from the
// EVE Static Data Export, via Fuzzwork's CSV conversion.
//
//   npm run data            # download (cached in .sde-cache/) and build
//   npm run data -- --fresh # force re-download after a game patch
//
// Nothing in the app hard-codes type IDs, blueprint materials, reprocessing
// yields, skill prerequisites or the star map: it all comes from here.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.sde-cache');
const OUT = path.join(ROOT, 'public', 'data');
const BASE = 'https://www.fuzzwork.co.uk/dump/latest/csv/';
const FRESH = process.argv.includes('--fresh');

const TABLES = [
  'invTypes', 'invGroups', 'invCategories', 'invMarketGroups', 'dgmTypeAttributes',
  'industryActivity', 'industryActivityMaterials', 'industryActivityProducts', 'industryActivitySkills',
  'invTypeMaterials', 'mapSolarSystems', 'mapSolarSystemJumps', 'mapRegions',
  'planetSchematics', 'planetSchematicsTypeMap', 'invMetaTypes',
];

// ---------------------------------------------------------------- CSV helpers
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

async function load(name) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${name}.csv`);
  if (FRESH || !fs.existsSync(file)) {
    process.stdout.write(`  downloading ${name}.csv ... `);
    const res = await fetch(`${BASE}${name}.csv`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log('ok');
  }
  return parseCsv(fs.readFileSync(file, 'utf8'));
}

const num = (v) => (v === '' || v == null ? null : Number(v));
const round = (v, d = 4) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

// ---------------------------------------------------------------- constants
const CAT = { SHIP: 6, MODULE: 7, CHARGE: 8, BLUEPRINT: 9, SKILL: 16, COMMODITY: 17, DRONE: 18, ASTEROID: 25, PLANETARY: 43, PI_RAW: 42 };
const MINERAL_GROUP = 18;
const MINING_GROUPS = new Set([54, 464, 483]); // Mining Laser, Strip Miner, Frequency Mining Laser
const GAS_MODULE_GROUPS = new Set([737, 4138]); // Gas Cloud Scoops (frigates), Gas Cloud Harvesters (barges)
const GAS_GROUPS = new Set([711, 4168]); // Harvestable Cloud, Compressed Gas
const MOON_ORE_GROUPS = new Set([1884, 1920, 1921, 1922, 1923]);
const ICE_GROUP = 465;
const MINING_UPGRADE_GROUP = 546;
const MINING_HULL_GROUPS = new Set([463, 543, 1283]); // Mining Barge, Exhumer, Expedition Frigate
const EXTRA_HULLS = new Set([32880, 89240, 89647]); // Venture, Pioneer, Pioneer Consortium Issue

const A = {
  hp: 9, hiSlots: 14, turretSlots: 102, shield: 263, armor: 265, sig: 552, agility: 70, mass: 4,
  duration: 73, miningAmount: 77, miningAmountBonus: 434, cpuPenalty: 1082,
  rank: 275, primary: 180, secondary: 181,
  oreHold: 1556, reprocessingSkillType: 790, metaGroup: 1692, techLevel: 422,
  oreBasicType: 2711, iceCycleBonus: 780,
};
const REQ_ATTRS = [[182, 277], [183, 278], [184, 279], [1285, 1286], [1289, 1287], [1290, 1288]];
// Ship bonus attributes we understand (see src/engine/mining.ts)
const HULL_BONUS_ATTRS = {
  207: 'miningAmountMultiplier',
  3177: 'roleOreYieldPct',
  5986: 'roleOreYieldPctDestroyer',
  3230: 'roleOreDurationPct',
  1842: 'miningFrigateYieldPct',
  3191: 'expeditionFrigateYieldPct',
  3181: 'bargeYieldPct',
  3197: 'exhumerYieldPct',
  3193: 'exhumerDurationPct',
  5820: 'oreDestroyerYieldPct',
  5822: 'oreDestroyerDurationPct',
  3187: 'bargeHoldPct',
  3198: 'exhumerHoldPct',
  // Ice
  3178: 'roleIceDurationPct',
  3167: 'expeditionFrigateIceDurationPct',
  3240: 'miningFrigateIceDurationPct',
  3182: 'bargeIceDurationPct',
  3194: 'exhumerIceDurationPct',
  // Gas
  3239: 'roleGasYieldPct',
  3225: 'roleGasDurationPct',
  5952: 'roleGasDurationPctDestroyer',
  3237: 'miningFrigateGasDurationPct',
  3183: 'bargeGasDurationPct',
  3226: 'exhumerGasDurationPct',
};

// Planet types → extractable P0 resources (game design, not in the SDE)
const PLANET_RESOURCES = {
  barren: ['Aqueous Liquids', 'Base Metals', 'Carbon Compounds', 'Microorganisms', 'Noble Metals'],
  gas: ['Aqueous Liquids', 'Base Metals', 'Ionic Solutions', 'Noble Gas', 'Reactive Gas'],
  ice: ['Aqueous Liquids', 'Heavy Metals', 'Microorganisms', 'Noble Gas', 'Planktic Colonies'],
  lava: ['Base Metals', 'Felsic Magma', 'Heavy Metals', 'Non-CS Crystals', 'Suspended Plasma'],
  oceanic: ['Aqueous Liquids', 'Carbon Compounds', 'Complex Organisms', 'Microorganisms', 'Planktic Colonies'],
  plasma: ['Base Metals', 'Heavy Metals', 'Noble Metals', 'Non-CS Crystals', 'Suspended Plasma'],
  storm: ['Aqueous Liquids', 'Base Metals', 'Ionic Solutions', 'Noble Gas', 'Suspended Plasma'],
  temperate: ['Aqueous Liquids', 'Autotrophs', 'Carbon Compounds', 'Complex Organisms', 'Microorganisms'],
};

// ---------------------------------------------------------------- build
async function main() {
  console.log('Loading SDE tables...');
  const t = {};
  for (const name of TABLES) t[name] = await load(name);

  const groups = new Map(t.invGroups.map((g) => [num(g.groupID), { name: g.groupName, cat: num(g.categoryID) }]));
  const categories = new Map(t.invCategories.map((c) => [num(c.categoryID), c.categoryName]));
  const types = new Map();
  for (const r of t.invTypes) {
    const id = num(r.typeID);
    const g = groups.get(num(r.groupID));
    types.set(id, {
      id, name: r.typeName, group: num(r.groupID), cat: g?.cat ?? null,
      vol: num(r.packagedVolume) ?? num(r.volume) ?? 0, portion: num(r.portionSize) ?? 1,
      basePrice: num(r.basePrice), published: r.published === '1', marketGroup: num(r.marketGroupID),
      techLevel: num(r.techLevel), metaLevel: num(r.metaLevel),
    });
  }
  const metaGroup = new Map(t.invMetaTypes.map((r) => [num(r.typeID), num(r.metaGroupID)]));
  const byName = new Map([...types.values()].filter((x) => x.published).map((x) => [x.name, x.id]));

  console.log('Indexing dogma attributes...');
  const attrs = new Map();
  for (const r of t.dgmTypeAttributes) {
    const id = num(r.typeID);
    let m = attrs.get(id);
    if (!m) attrs.set(id, (m = new Map()));
    m.set(num(r.attributeID), num(r.valueFloat) ?? num(r.valueInt));
  }
  const attr = (id, a) => attrs.get(id)?.get(a) ?? null;
  const reqSkills = (id) => {
    const out = [];
    for (const [s, l] of REQ_ATTRS) {
      const sk = attr(id, s), lv = attr(id, l);
      if (sk && lv) out.push([sk, lv]);
    }
    return out;
  };

  // Every type the app references is collected here and emitted to types.json
  const used = new Set();
  const use = (id) => { if (id != null && types.has(id)) used.add(id); return id; };

  // ---- Skills
  const skills = {};
  for (const ty of types.values()) {
    if (ty.cat !== CAT.SKILL || !ty.published) continue;
    skills[ty.id] = {
      name: ty.name, group: groups.get(ty.group)?.name, rank: attr(ty.id, A.rank) ?? 1,
      primary: attr(ty.id, A.primary), secondary: attr(ty.id, A.secondary),
      req: reqSkills(ty.id),
    };
  }

  // ---- Minerals
  const minerals = [...types.values()].filter((x) => x.group === MINERAL_GROUP && x.published && x.marketGroup)
    .sort((a, b) => a.id - b.id).map((x) => use(x.id));

  // ---- Ores (asteroids incl. compressed, moon ore, ice, gas)
  const oreKind = (ty) => (ty.group === ICE_GROUP ? 'ice' : MOON_ORE_GROUPS.has(ty.group) ? 'moon' : GAS_GROUPS.has(ty.group) ? 'gas' : 'asteroid');
  const reprocess = {};
  for (const r of t.invTypeMaterials) {
    const id = num(r.typeID);
    const ty = types.get(id);
    if (!ty || ty.cat !== CAT.ASTEROID || !ty.published) continue;
    (reprocess[id] ??= []).push([use(num(r.materialTypeID)), num(r.quantity)]);
  }
  const ores = [];
  for (const ty of types.values()) {
    if (!ty.published) continue;
    const isGas = GAS_GROUPS.has(ty.group) && ty.marketGroup;
    if (!isGas && (ty.cat !== CAT.ASTEROID || !reprocess[ty.id])) continue;
    const compressed = ty.name.startsWith('Compressed ');
    const rawName = compressed ? ty.name.slice('Compressed '.length) : ty.name;
    const kind = oreKind(ty);
    const rawId = compressed ? (byName.get(rawName) ?? null) : ty.id;
    const baseId = attr(ty.id, A.oreBasicType) ?? rawId ?? ty.id;
    ores.push({
      id: use(ty.id), name: ty.name, kind, groupName: groups.get(ty.group)?.name,
      family: kind === 'asteroid' ? groups.get(ty.group)?.name : types.get(baseId)?.name ?? rawName,
      compressed, rawId, baseId,
      skill: attr(ty.id, A.reprocessingSkillType),
      vol: ty.vol,
      portion: ty.portion,
    });
  }
  for (const o of ores) {
    if (!o.compressed) o.compressedId = ores.find((c) => c.compressed && c.rawId === o.id)?.id ?? null;
  }

  // ---- Mining hulls & modules
  const hulls = [];
  for (const ty of types.values()) {
    if (!ty.published || ty.cat !== CAT.SHIP) continue;
    if (!MINING_HULL_GROUPS.has(ty.group) && !EXTRA_HULLS.has(ty.id)) continue;
    const bonuses = {};
    for (const [a, key] of Object.entries(HULL_BONUS_ATTRS)) {
      const v = attr(ty.id, Number(a));
      if (v != null && v !== 0) bonuses[key] = v;
    }
    const isBarge = ty.group === 463 || ty.group === 543;
    hulls.push({
      id: use(ty.id), name: ty.name, group: groups.get(ty.group)?.name,
      hold: attr(ty.id, A.oreHold) ?? 0,
      lowSlots: attr(ty.id, 12) ?? 0,
      hiSlots: attr(ty.id, A.hiSlots) ?? 0,
      turrets: isBarge ? attr(ty.id, A.hiSlots) ?? 2 : attr(ty.id, A.turretSlots) ?? 0,
      usesStrip: isBarge,
      ehp: Math.round((attr(ty.id, A.shield) ?? 0) + (attr(ty.id, A.armor) ?? 0) + (attr(ty.id, A.hp) ?? 0)),
      agility: attr(ty.id, A.agility), mass: types.get(ty.id) ? attr(ty.id, A.mass) : null,
      bonuses, req: reqSkills(ty.id),
    });
  }
  const modules = [];
  for (const ty of types.values()) {
    if (!ty.published) continue;
    if (MINING_GROUPS.has(ty.group) || GAS_MODULE_GROUPS.has(ty.group)) {
      const amt = attr(ty.id, A.miningAmount);
      const dur = attr(ty.id, A.duration);
      if (!amt || !dur) continue; // abyssal modules have rolled stats
      const activity = GAS_MODULE_GROUPS.has(ty.group) ? 'gas' : /ice/i.test(ty.name) ? 'ice' : 'ore';
      modules.push({
        id: use(ty.id), name: ty.name, kind: 'miner', activity,
        // Strip miners, ice harvesters and gas harvesters fit mining barges/exhumers only
        strip: ty.group === 464 || ty.group === 4138,
        deepCore: /deep core/i.test(ty.name), amount: amt, durationMs: dur, req: reqSkills(ty.id),
      });
    } else if (ty.group === MINING_UPGRADE_GROUP) {
      if (/civilian/i.test(ty.name)) continue;
      const b = attr(ty.id, A.miningAmountBonus);
      const ice = attr(ty.id, A.iceCycleBonus);
      if (b) modules.push({ id: use(ty.id), name: ty.name, kind: 'upgrade', activity: 'ore', bonusPct: b, req: reqSkills(ty.id) });
      else if (ice) modules.push({ id: use(ty.id), name: ty.name, kind: 'upgrade', activity: 'ice', bonusPct: ice, req: reqSkills(ty.id) });
    }
  }

  // ---- Attribute implants (Cyber Learning group): used to separate base attributes from
  // implant bonuses and to suggest training implants.
  const ATTR_BONUS = { 175: 'charisma', 176: 'intelligence', 177: 'memory', 178: 'perception', 179: 'willpower' };
  const implants = [];
  for (const ty of types.values()) {
    if (!ty.published || (ty.group !== 300 && ty.group !== 745)) continue; // Cyber Implant sets, Cyber Learning
    const bonus = {};
    for (const [a, k] of Object.entries(ATTR_BONUS)) { const v = attr(ty.id, Number(a)); if (v) bonus[k] = v; }
    if (!Object.keys(bonus).length) continue;
    implants.push({ id: use(ty.id), name: ty.name, slot: attr(ty.id, 331), bonus, market: Boolean(ty.marketGroup) });
  }

  // ---- Blueprints (manufacturing, T1 + seeded/obtainable)
  console.log('Building blueprints...');
  const mfgTime = new Map();
  const meTime = new Map();
  for (const r of t.industryActivity) {
    if (r.activityID === '1') mfgTime.set(num(r.typeID), num(r.time));
    if (r.activityID === '4') meTime.set(num(r.typeID), num(r.time)); // material efficiency research, level 1
  }
  const mats = new Map();
  for (const r of t.industryActivityMaterials) {
    if (r.activityID !== '1') continue;
    const id = num(r.typeID);
    (mats.get(id) ?? mats.set(id, []).get(id)).push([num(r.materialTypeID), num(r.quantity)]);
  }
  const bpSkills = new Map();
  for (const r of t.industryActivitySkills) {
    if (r.activityID !== '1') continue;
    const id = num(r.typeID);
    (bpSkills.get(id) ?? bpSkills.set(id, []).get(id)).push([num(r.skillID), num(r.level)]);
  }
  const mineralSet = new Set(minerals);
  const blueprints = [];
  for (const r of t.industryActivityProducts) {
    if (r.activityID !== '1') continue;
    const bpId = num(r.typeID), productId = num(r.productTypeID);
    const bp = types.get(bpId), prod = types.get(productId);
    if (!bp?.published || !prod?.published || !prod.marketGroup) continue;
    if (prod.techLevel && prod.techLevel > 1) continue; // T2/T3 need invention — out of scope for now
    // Only genuine Tech I products: faction/storyline/limited-time items have blueprints you can't buy
    const mg = metaGroup.get(productId);
    if ((mg != null && mg !== 1 && mg !== 54) || (prod.metaLevel ?? 0) > 0) continue;
    if (![CAT.SHIP, CAT.MODULE, CAT.CHARGE, CAT.DRONE, 22, 87, 65, 66, CAT.COMMODITY, 32, 39, 40, 41, 46].includes(prod.cat)) continue;
    const m = mats.get(bpId);
    if (!m?.length) continue;
    const mineralShare = m.every(([id]) => mineralSet.has(id));
    blueprints.push({
      bp: use(bpId), product: use(productId), qty: num(r.quantity), time: mfgTime.get(bpId) ?? 0,
      meTime: meTime.get(bpId) ?? null,
      mats: m.map(([id, q]) => [use(id), q]), skills: bpSkills.get(bpId) ?? [],
      mineralsOnly: mineralShare, bpoSeeded: Boolean(bp.marketGroup), bpoPrice: bp.basePrice,
      cat: categories.get(prod.cat), group: groups.get(prod.group)?.name,
    });
  }

  // ---- Planetary Industry
  const piTier = (ty) => {
    const g = ty.group;
    if (g === 1032 || g === 1033 || g === 1035) return 0;
    return { 1042: 1, 1034: 2, 1040: 3, 1041: 4 }[g] ?? null;
  };
  const schematics = {};
  for (const r of t.planetSchematics) schematics[num(r.schematicID)] = { name: r.schematicName, cycle: num(r.cycleTime), in: [], out: null };
  for (const r of t.planetSchematicsTypeMap) {
    const s = schematics[num(r.schematicID)];
    if (!s) continue;
    const pair = [use(num(r.typeID)), num(r.quantity)];
    if (r.isInput === '1') s.in.push(pair); else s.out = pair;
  }
  const piTypes = {};
  for (const ty of types.values()) {
    const tier = ty.published ? piTier(ty) : null;
    if (tier != null) { piTypes[ty.id] = tier; use(ty.id); }
  }
  const planetResources = Object.fromEntries(
    Object.entries(PLANET_RESOURCES).map(([k, names]) => [k, names.map((n) => use(byName.get(n)))]),
  );

  // ---- Star map (k-space only)
  console.log('Building star map...');
  const regions = Object.fromEntries(
    t.mapRegions.filter((r) => num(r.regionID) < 11000000).map((r) => [num(r.regionID), r.regionName]),
  );
  const systems = [];
  const sysIdx = new Map();
  for (const r of t.mapSolarSystems) {
    const rid = num(r.regionID);
    if (!regions[rid]) continue;
    sysIdx.set(num(r.solarSystemID), systems.length);
    systems.push([num(r.solarSystemID), r.solarSystemName, round(num(r.security), 4), rid]);
  }
  const adj = systems.map(() => []);
  for (const r of t.mapSolarSystemJumps) {
    const a = sysIdx.get(num(r.fromSolarSystemID)), b = sysIdx.get(num(r.toSolarSystemID));
    if (a != null && b != null) adj[a].push(b);
  }

  // ---- Types table (only what's referenced)
  for (const b of blueprints) b.mats.forEach(([id]) => use(id));
  const typesOut = {};
  for (const id of [...used].sort((a, b) => a - b)) {
    const ty = types.get(id);
    typesOut[id] = [ty.name, ty.vol, ty.portion, groups.get(ty.group)?.name ?? '', ty.basePrice ?? 0];
  }

  // ---- Write
  fs.mkdirSync(OUT, { recursive: true });
  const write = (name, data) => {
    const file = path.join(OUT, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(data));
    console.log(`  ${name}.json  ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  };
  console.log('Writing public/data ...');
  write('types', typesOut);
  write('skills', skills);
  write('industry', { minerals, ores, reprocess, hulls, modules, blueprints, implants });
  write('pi', { schematics, piTypes, planetResources });
  write('map', { regions, systems, adj });
  write('meta', {
    generatedAt: new Date().toISOString(),
    counts: { types: used.size, skills: Object.keys(skills).length, blueprints: blueprints.length, ores: ores.length, systems: systems.length },
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
