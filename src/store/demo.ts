import type { GameData } from '../data/gameData';
import type { LedgerEntry, Planet, PlanetPin } from '../engine/types';

/** Sample colonies for demo mode, built from real schematic IDs in the static data. */
export function buildDemoPlanets(data: GameData, now: number): Planet[] {
  const sid = (name: string) => [...data.pi.schematics.entries()].find(([, s]) => s.name === name)?.[0];
  const tid = (name: string) => data.typeByName.get(name.toLowerCase()) ?? 0;
  let pin = 1;
  const ecu = (product: string, perCycle: number, hoursLeft: number, hoursRun: number): PlanetPin => ({
    pinId: pin++, typeId: 0,
    extractor: {
      productTypeId: tid(product), cycleTime: 1800, qtyPerCycle: perCycle,
      installTime: new Date(now - hoursRun * 3600e3).toISOString(),
      expiryTime: new Date(now + hoursLeft * 3600e3).toISOString(),
    },
  });
  const fac = (schematic: string): PlanetPin => ({ pinId: pin++, typeId: 0, schematicId: sid(schematic) });

  return [
    {
      planetId: 1, name: 'Demo Barren IV', planetType: 'barren', systemId: 30002187, upgradeLevel: 4,
      pins: [
        ecu('Base Metals', 5600, 9.4, 14), ecu('Noble Metals', 6400, 1.7, 22),
        fac('Reactive Metals'), fac('Reactive Metals'), fac('Precious Metals'), fac('Precious Metals'), fac('Mechanical Parts'),
      ],
    },
    {
      planetId: 2, name: 'Demo Gas VII', planetType: 'gas', systemId: 30002187, upgradeLevel: 4,
      pins: [
        ecu('Aqueous Liquids', 6100, 30, 18), ecu('Ionic Solutions', 6300, -2, 48),
        fac('Water'), fac('Water'), fac('Electrolytes'), fac('Electrolytes'), fac('Coolant'),
      ],
    },
  ];
}

/** Three weeks of plausible mining-ledger entries near Amarr for demo mode. */
export function buildDemoLedger(data: GameData, now: number): LedgerEntry[] {
  const amarr = data.map.indexByName.get('amarr');
  if (amarr == null) return [];
  const near = data.map.adj[amarr].slice(0, 2).map((i) => data.map.ids[i]);
  const out: LedgerEntry[] = [];
  for (let d = 20; d >= 0; d--) {
    if ([1, 3].includes(d % 7)) continue; // a couple of days off each week
    const date = new Date(now - d * 86400e3).toISOString().slice(0, 10);
    const sys = near[d % near.length] ?? data.map.ids[amarr];
    const m3 = 26000 + ((d * 3371) % 9000); // ~1.5 h in a Pioneer
    out.push({ date, typeId: 1230, quantity: Math.round((m3 * 0.6) / 0.1), systemId: sys });
    out.push({ date, typeId: 1228, quantity: Math.round((m3 * 0.4) / 0.15), systemId: sys });
  }
  return out;
}
