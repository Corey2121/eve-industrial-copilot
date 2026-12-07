// Where each ore family can be found. This is game-design knowledge that is NOT in the
// static data export, so it lives here as an editable table. Adjust as CCP moves ores around.
//
// minSec/maxSec use the in-game rounded security status. `risk` (1–10) is a rough
// gank/PvP exposure score used to discount ISK/hour by your risk tolerance.

export interface OreZone {
  /** Base ore/ice/gas name, or an SDE group name such as "Rare Moon Asteroids". */
  family: string;
  kind?: 'asteroid' | 'moon' | 'ice' | 'gas';
  /** Only found in these regions (ice belts follow faction space). */
  regions?: string[];
  /** Extra caveat shown next to the location. */
  note?: string;
  where: string;
  minSec: number;
  maxSec: number;
  risk: number;
  /** Only in high-sec systems bordering low-sec (special anomalies). */
  borderOnly?: boolean;
}

export const ORE_ZONES: OreZone[] = [
  { family: 'Veldspar', where: 'High-sec belts & anomalies', minSec: 0.5, maxSec: 1.0, risk: 1 },
  { family: 'Scordite', where: 'High-sec belts & anomalies', minSec: 0.5, maxSec: 1.0, risk: 1 },
  { family: 'Pyroxeres', where: 'High-sec 0.5–0.9', minSec: 0.5, maxSec: 0.9, risk: 2 },
  { family: 'Plagioclase', where: 'High-sec 0.5–0.9', minSec: 0.5, maxSec: 0.9, risk: 2 },
  { family: 'Omber', where: 'High-sec 0.5–0.7', minSec: 0.5, maxSec: 0.7, risk: 3 },
  { family: 'Kernite', where: 'High-sec 0.5–0.7', minSec: 0.5, maxSec: 0.7, risk: 3 },
  { family: 'Mordunium', where: '0.5 systems bordering low-sec', minSec: 0.5, maxSec: 0.5, risk: 4, borderOnly: true },
  { family: 'Ytirium', where: '0.5 systems bordering low-sec', minSec: 0.5, maxSec: 0.5, risk: 5, borderOnly: true },
  { family: 'Eifyrium', where: '0.5 systems bordering low-sec', minSec: 0.5, maxSec: 0.5, risk: 6, borderOnly: true },
  { family: 'Ducinium', where: '0.5 systems bordering low-sec', minSec: 0.5, maxSec: 0.5, risk: 6, borderOnly: true },
  { family: 'Jaspet', where: 'Low-sec', minSec: 0.1, maxSec: 0.4, risk: 7 },
  { family: 'Hemorphite', where: 'Low-sec', minSec: 0.1, maxSec: 0.4, risk: 7 },
  { family: 'Hedbergite', where: 'Low-sec', minSec: 0.1, maxSec: 0.4, risk: 7 },
  { family: 'Gneiss', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 9 },
  { family: 'Dark Ochre', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 9 },
  { family: 'Crokite', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 9 },
  { family: 'Spodumain', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 9 },
  { family: 'Bistot', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 10 },
  { family: 'Arkonor', where: 'Null-sec', minSec: -1, maxSec: 0.0, risk: 10 },

  // ---- Moon ore: only available when a corp refinery (Athanor/Tatara) fractures a moon chunk.
  // High-sec moons only contain ubiquitous (R4) moon ore.
  { family: 'Ubiquitous Moon Asteroids', kind: 'moon', where: 'Moon fractures, any security', minSec: -1, maxSec: 1.0, risk: 2, note: 'needs access to a corp moon drill' },
  { family: 'Common Moon Asteroids', kind: 'moon', where: 'Low/null-sec moon fractures', minSec: -1, maxSec: 0.4, risk: 7, note: 'needs access to a corp moon drill' },
  { family: 'Uncommon Moon Asteroids', kind: 'moon', where: 'Low/null-sec moon fractures', minSec: -1, maxSec: 0.4, risk: 7, note: 'needs access to a corp moon drill' },
  { family: 'Rare Moon Asteroids', kind: 'moon', where: 'Low/null-sec moon fractures', minSec: -1, maxSec: 0.4, risk: 8, note: 'needs access to a corp moon drill' },
  { family: 'Exceptional Moon Asteroids', kind: 'moon', where: 'Low/null-sec moon fractures', minSec: -1, maxSec: 0.4, risk: 9, note: 'needs access to a corp moon drill' },

  // ---- Ice: belts/anomalies follow faction space (the isotope matches that race's capital fuel).
  { family: 'Clear Icicle', kind: 'ice', where: 'High-sec ice fields, Amarr space', minSec: 0.5, maxSec: 1.0, risk: 2, regions: ['Domain', 'Kador', 'Kor-Azor', 'Tash-Murkon', 'The Bleak Lands', 'Devoid', 'Khanid', 'Genesis'] },
  { family: 'Glacial Mass', kind: 'ice', where: 'High-sec ice fields, Minmatar space', minSec: 0.5, maxSec: 1.0, risk: 2, regions: ['Heimatar', 'Metropolis', 'Molden Heath'] },
  { family: 'Blue Ice', kind: 'ice', where: 'High-sec ice fields, Gallente space', minSec: 0.5, maxSec: 1.0, risk: 2, regions: ['Essence', 'Everyshore', 'Sinq Laison', 'Verge Vendor', 'Placid', 'Solitude'] },
  { family: 'White Glaze', kind: 'ice', where: 'High-sec ice fields, Caldari space', minSec: 0.5, maxSec: 1.0, risk: 2, regions: ['The Forge', 'Lonetrek', 'The Citadel', 'Black Rise'] },
  { family: 'Glare Crust', kind: 'ice', where: 'Low/null-sec ice fields', minSec: -1, maxSec: 0.4, risk: 7 },
  { family: 'Dark Glitter', kind: 'ice', where: 'Low/null-sec ice fields', minSec: -1, maxSec: 0.4, risk: 8 },
  { family: 'Gelidus', kind: 'ice', where: 'Null-sec ice fields', minSec: -1, maxSec: 0.0, risk: 9 },
  { family: 'Krystallos', kind: 'ice', where: 'Null-sec ice fields', minSec: -1, maxSec: 0.0, risk: 9 },

  // ---- Gas: cosmic signatures/anomalies; scan them down. Booster gases are region-specific.
  { family: 'Mykoserocin', kind: 'gas', where: 'High/low-sec gas sites (scan down)', minSec: 0.1, maxSec: 1.0, risk: 4, note: 'sites are region-specific' },
  { family: 'Cytoserocin', kind: 'gas', where: 'Low/null-sec gas sites (scan down)', minSec: -1, maxSec: 0.4, risk: 8, note: 'sites are region-specific' },
  { family: 'Fullerite', kind: 'gas', where: 'Wormhole space only', minSec: 99, maxSec: 99, risk: 10, note: 'site NPCs spawn after ~20 min' },
];

export const RISK_LIMIT = { low: 3, medium: 6, high: 10 } as const;

/** Zone for an ore: exact base name, then its SDE group (moon ore rarity), then gas family suffix. */
export function zoneFor(family: string, groupName?: string): OreZone | undefined {
  return ORE_ZONES.find((z) => z.family === family) ??
    (groupName ? ORE_ZONES.find((z) => z.family === groupName) : undefined) ??
    ORE_ZONES.find((z) => z.kind === 'gas' && family.includes(z.family));
}

const zoneLabel = (z: OreZone) =>
  z.kind === 'moon' ? z.family.replace(' Asteroids', ' ore') : z.kind === 'gas' ? `${z.family} gas` : z.family;

/** What can be mined in a system of this (rounded) security, by activity. */
export function resourcesForSystem(sec: number, borderHighsec: boolean, region?: string, kinds?: OreZone['kind'][]): string[] {
  const r = Math.round(sec * 10) / 10;
  return ORE_ZONES.filter((z) => r >= z.minSec && r <= z.maxSec && (!z.borderOnly || borderHighsec) &&
    (!z.regions || (region != null && z.regions.includes(region))) &&
    (!kinds || kinds.includes(z.kind ?? 'asteroid'))).map(zoneLabel);
}

/** Asteroid ore families expected in a system of this (rounded) security. */
export function oresForSecurity(sec: number, borderHighsec: boolean): string[] {
  return resourcesForSystem(sec, borderHighsec, undefined, ['asteroid']);
}
