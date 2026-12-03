import type { GameData } from '../data/gameData';
import type { Planet, PlanetPin } from '../engine/types';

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
