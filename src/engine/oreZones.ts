// Where each ore family can be found. This is game-design knowledge that is NOT in the
// static data export, so it lives here as an editable table. Adjust as CCP moves ores around.
//
// minSec/maxSec use the in-game rounded security status. `risk` (1–10) is a rough
// gank/PvP exposure score used to discount ISK/hour by your risk tolerance.

export interface OreZone {
  family: string;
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
];

export const RISK_LIMIT = { low: 3, medium: 6, high: 10 } as const;

export function zoneFor(family: string): OreZone | undefined {
  return ORE_ZONES.find((z) => z.family === family);
}

/** Ore families expected in a system of this (rounded) security. */
export function oresForSecurity(sec: number, borderHighsec: boolean): string[] {
  const r = Math.round(sec * 10) / 10;
  return ORE_ZONES.filter((z) => r >= z.minSec && r <= z.maxSec && (!z.borderOnly || borderHighsec)).map((z) => z.family);
}
