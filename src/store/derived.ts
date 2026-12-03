// Memoised selectors that combine store state with the engine. Views call these hooks.

import { useMemo } from 'react';
import { gameData } from '../data/gameData';
import { fees } from '../engine/fees';
import { aggregate, analyzeInventory } from '../engine/inventory';
import { rankBuilds, type CandidateFilter, type FactoryCtx } from '../engine/manufacturing';
import { currentFit } from '../engine/mining';
import { analyzePlanet } from '../engine/pi';
import { plan } from '../engine/planner';
import { HUBS, type OwnedBlueprint } from '../engine/types';
import { useApp } from './app';

export function useFees() {
  const settings = useApp((s) => s.settings);
  const skills = useApp((s) => s.character.skills);
  return useMemo(() => fees(settings, skills), [settings, skills]);
}

export function usePriceCtx() {
  const prices = useApp((s) => s.prices);
  const f = useFees();
  return useMemo(() => ({ prices, fees: f }), [prices, f]);
}

export function useOwnedBlueprints() {
  const bps = useApp((s) => s.character.blueprints);
  return useMemo(() => {
    const m = new Map<number, OwnedBlueprint>();
    for (const b of bps) {
      const prev = m.get(b.typeId);
      // Prefer originals, then best ME
      if (!prev || (b.runs === -1 && prev.runs !== -1) || (b.runs === prev.runs && b.me > prev.me)) m.set(b.typeId, b);
    }
    return m;
  }, [bps]);
}

/** Manufacturing cost index for the factory system (or the system you're in, or the trade hub). */
export function useCostIndex() {
  const settings = useApp((s) => s.settings);
  const prices = useApp((s) => s.prices);
  const location = useApp((s) => s.character.location);
  return useMemo(() => {
    const d = gameData();
    const byName = settings.factory.systemName ? d.map.indexByName.get(settings.factory.systemName.toLowerCase()) : undefined;
    const systemId = byName != null ? d.map.ids[byName] : location?.systemId ?? HUBS[settings.hub].systemId;
    return { systemId, index: prices.costIndices[systemId] ?? 0.03, known: prices.costIndices[systemId] != null };
  }, [settings, prices.costIndices, location]);
}

export function useFactoryCtx(): FactoryCtx {
  const settings = useApp((s) => s.settings);
  const skills = useApp((s) => s.character.skills);
  const pc = usePriceCtx();
  const owned = useOwnedBlueprints();
  const ci = useCostIndex();
  return useMemo(() => ({ ...pc, settings, skills, owned, costIndex: ci.index }), [pc, settings, skills, owned, ci.index]);
}

export function useRankedBuilds(filter: CandidateFilter) {
  const ctx = useFactoryCtx();
  return useMemo(() => rankBuilds(gameData(), ctx, filter), [ctx, filter]);
}

const ALL_MINERAL_BUILDS: CandidateFilter = { mineralsOnly: true, ownedOnly: false, category: 'all', search: '' };

export function useAssets() {
  const manual = useApp((s) => s.manualAssets);
  const assets = useApp((s) => s.character.assets);
  return manual ?? assets;
}

export function useInventoryReport(locationId: number | 'all') {
  const ctx = useFactoryCtx();
  const assets = useAssets();
  const ownedOnly = useApp((s) => s.settings.ownedBlueprintsOnly);
  const filter = useMemo(() => ({ ...ALL_MINERAL_BUILDS, ownedOnly }), [ownedOnly]);
  const ranked = useRankedBuilds(filter);
  return useMemo(() => analyzeInventory(gameData(), aggregate(assets, locationId), ranked, ctx), [assets, locationId, ranked, ctx]);
}

export function useCurrentFit() {
  const settings = useApp((s) => s.settings);
  const skills = useApp((s) => s.character.skills);
  const ship = useApp((s) => s.character.shipTypeId);
  return useMemo(() => currentFit(gameData(), skills, settings, ship), [settings, skills, ship]);
}

export function usePlanetReports(priceSide: 'buy' | 'sell' = 'buy') {
  const planets = useApp((s) => s.character.planets);
  const pc = usePriceCtx();
  // Recompute once a minute for extractor states; countdowns tick on their own.
  const minute = Math.floor(Date.now() / 60000);
  return useMemo(() => planets.map((p) => analyzePlanet(gameData(), p, Date.now(), pc, priceSide)), [planets, pc, priceSide, minute]);
}

export function usePlan() {
  const ch = useApp((s) => s.character);
  const settings = useApp((s) => s.settings);
  const prices = useApp((s) => s.prices);
  const owned = useOwnedBlueprints();
  const ci = useCostIndex();
  const reports = usePlanetReports('buy');
  return useMemo(() => {
    const measured = reports.length ? (reports.reduce((s, r) => s + r.dailyValue, 0) / reports.length) * 7 : null;
    return plan({
      data: gameData(), skills: ch.skills, attrs: ch.attributes, queue: ch.queue, settings, prices, owned,
      costIndex: ci.index, piWeeklyPerPlanetMeasured: measured, planetsActive: reports.length,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ch.skills, ch.attributes, ch.queue, settings, prices, owned, ci.index, reports.length, reports.map((r) => Math.round(r.dailyValue / 1e5)).join()]);
}
