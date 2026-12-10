import type { GameData } from '../data/gameData';
import type { JournalEntry, LedgerEntry, MarketOrder, Planet, PlanetPin, WalletData, WalletTransaction } from '../engine/types';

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

/** Two sell orders in Amarr so the Market tab has something to check against the live order book. */
export function buildDemoOrders(now: number): MarketOrder[] {
  const issued = new Date(now - 3 * 86400e3).toISOString();
  return [
    { orderId: 1, typeId: 2454, regionId: 10000002, locationId: 60003760, price: 0, volumeTotal: 200, volumeRemain: 130, isBuy: false, issued, duration: 90 },
    { orderId: 2, typeId: 34, regionId: 10000002, locationId: 60003760, price: 0, volumeTotal: 500000, volumeRemain: 500000, isBuy: true, issued, duration: 30 },
  ];
}

/** A month of plausible sales: compressed ore, minerals and a couple of builds. */
export function buildDemoWallet(data: GameData, now: number): WalletData {
  const name = (n: string) => data.typeByName.get(n.toLowerCase()) ?? 0;
  const rows: [string, number, number, boolean][] = [
    ['Compressed Kernite', 12000, 330, false], ['Compressed Plagioclase', 30000, 34, false], ['Compressed Pyroxeres', 20000, 27, false],
    ['Tritanium', 800000, 3.9, false], ['Small Remote Armor Repairer I', 140, 12500, false], ['Hobgoblin I', 300, 3900, false],
    ['Pyerite', 50000, 16, true],
  ];
  const transactions: WalletTransaction[] = [];
  const journal: JournalEntry[] = [];
  let id = 1;
  rows.forEach(([n, qty, price, isBuy], i) => {
    for (let k = 0; k < 3; k++) {
      const date = new Date(now - (i * 3 + k * 7 + 1) * 86400e3).toISOString();
      const q = Math.round(qty / 3);
      transactions.push({ id, date, typeId: name(n), quantity: q, unitPrice: price * (1 + (k - 1) * 0.03), isBuy, locationId: 60008494, journalRefId: 1000 + id });
      journal.push({ id: 1000 + id, date, refType: 'market_transaction', amount: (isBuy ? -1 : 1) * q * price });
      if (!isBuy) journal.push({ id: 5000 + id, date, refType: 'transaction_tax', amount: -q * price * 0.0668, contextId: id, contextType: 'market_transaction_id' });
      id++;
    }
  });
  journal.push({ id: 9001, date: new Date(now - 5 * 86400e3).toISOString(), refType: 'brokers_fee', amount: -1_250_000 });
  journal.push({ id: 9002, date: new Date(now - 6 * 86400e3).toISOString(), refType: 'industry_job_tax', amount: -840_000 });
  journal.push({ id: 9003, date: new Date(now - 2 * 86400e3).toISOString(), refType: 'planetary_export_tax', amount: -410_000 });
  return { balance: 184_350_000, transactions, journal };
}
