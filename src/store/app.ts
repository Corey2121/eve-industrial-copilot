import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { gameData, loadGameData } from '../data/gameData';
import { beginLogin, completeLoginFromUrl, loadSession, logout as clearSession, type AuthSession } from '../esi/auth';
import {
  DEMO_CHARACTER, fetchAssets, fetchAttributes, fetchBlueprints, fetchJobs, fetchMiningFit, fetchMiningLedger, fetchPlanets,
  fetchQueue, fetchShipAndLocation, fetchSkills,
} from '../esi/character';
import { buildDemoLedger, buildDemoPlanets } from './demo';
import { fetchAllHubQuotes, fetchHistory, fetchPriceBook, lastPriceBook } from '../market/prices';
import {
  DEFAULT_SETTINGS, EMPTY_PRICES, type AssetStack, type CharacterData, type HubId, type PriceBook, type Quote, type Settings,
} from '../engine/types';

const demoCharacter = (): CharacterData => ({
  ...DEMO_CHARACTER, planets: buildDemoPlanets(gameData(), Date.now()), miningLedger: buildDemoLedger(gameData(), Date.now()),
});

export type Tab = 'today' | 'inventory' | 'mining' | 'industry' | 'planets' | 'skills' | 'settings';

interface AppState {
  ready: boolean;
  loadError: string | null;
  session: AuthSession | null;
  character: CharacterData;
  manualAssets: AssetStack[] | null; // pasted inventory overrides ESI assets
  settings: Settings;
  prices: PriceBook;
  /** Quotes at every hub for items being compared (loaded on demand). */
  hubQuotes: Partial<Record<HubId, Record<number, Quote>>>;
  syncing: Record<string, boolean>;
  messages: { id: number; text: string; tone: 'info' | 'warn' | 'error' }[];
  tab: Tab;
  fittingName: string | null;

  init: () => Promise<void>;
  login: (clientId: string) => Promise<void>;
  logout: () => void;
  syncFast: () => Promise<void>;
  syncSlow: () => Promise<void>;
  refreshPrices: (force?: boolean) => Promise<void>;
  loadHistory: (typeIds: number[]) => Promise<void>;
  loadHubQuotes: (typeIds: number[]) => Promise<void>;
  setSettings: (patch: Partial<Settings>) => void;
  setTab: (t: Tab) => void;
  setManualAssets: (a: AssetStack[] | null) => void;
  notify: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  dismiss: (id: number) => void;
}

let msgId = 1;

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      ready: false,
      loadError: null,
      session: null,
      character: DEMO_CHARACTER,
      manualAssets: null,
      settings: DEFAULT_SETTINGS,
      prices: EMPTY_PRICES,
      hubQuotes: {},
      syncing: {},
      messages: [],
      tab: 'today',
      fittingName: null,

      async init() {
        try {
          await loadGameData();
        } catch (e) {
          set({ loadError: String((e as Error).message ?? e) });
          return;
        }
        let session = loadSession();
        try {
          const fresh = await completeLoginFromUrl();
          if (fresh) session = fresh;
        } catch (e) {
          get().notify((e as Error).message, 'error');
        }
        const hashTab = window.location.hash.replace('#', '') as Tab;
        if (hashTab) set({ tab: hashTab });

        if (session) {
          const sameChar = get().character.id === session.characterId;
          set({ session, character: sameChar ? get().character : { ...DEMO_CHARACTER, id: session.characterId, name: session.characterName, isDemo: false, assets: [], skills: {} } });
        } else if (get().character.isDemo || !get().character.id) {
          set({ character: demoCharacter() });
        }

        const cachedPrices = await lastPriceBook(get().settings.hub);
        if (cachedPrices) set({ prices: cachedPrices });
        set({ ready: true });

        void get().refreshPrices();
        if (session) {
          await get().syncFast();
          void get().syncSlow();
        }
      },

      async login(clientId) {
        await beginLogin(clientId);
      },

      logout() {
        clearSession();
        set({ session: null, character: demoCharacter(), fittingName: null });
      },

      async syncFast() {
        const s = get().session;
        if (!s) return;
        set({ syncing: { ...get().syncing, fast: true } });
        const id = s.characterId;
        try {
          const [sk, queue, attrs, shipLoc] = await Promise.all([
            fetchSkills(id), fetchQueue(id).catch(() => []), fetchAttributes(id).catch(() => get().character.attributes), fetchShipAndLocation(id),
          ]);
          const prev = get().character;
          const before = Object.fromEntries(Object.entries(prev.skills).map(([k, v]) => [k, v.level]));
          set({
            character: {
              ...prev, id, name: s.characterName, isDemo: false, skills: sk.skills, totalSp: sk.totalSp, queue, attributes: attrs,
              shipTypeId: shipLoc.shipTypeId, location: shipLoc.location ?? prev.location,
              lastSync: { ...prev.lastSync, skills: Date.now(), location: Date.now() },
            },
          });
          const newly = Object.entries(sk.skills).filter(([k, v]) => before[k] != null && v.level > before[k]);
          if (newly.length) {
            const d = gameData();
            get().notify(`Skills trained since last sync: ${newly.map(([k, v]) => `${d.skills.get(+k)?.name} ${v.level}`).join(', ')}. Plan updated.`, 'info');
          }
          if (shipLoc.location && !get().settings.factory.systemName) {
            const idx = gameData().map.indexById.get(shipLoc.location.systemId);
            if (idx != null) get().setSettings({ factory: { ...get().settings.factory, systemName: gameData().map.names[idx] } });
          }
        } catch (e) {
          get().notify(`Character sync failed: ${(e as Error).message}`, 'error');
          if (!loadSession()) set({ session: null });
        } finally {
          set({ syncing: { ...get().syncing, fast: false } });
        }
      },

      async syncSlow() {
        const s = get().session;
        if (!s) return;
        set({ syncing: { ...get().syncing, slow: true } });
        const id = s.characterId;
        const d = gameData();
        const tryOr = async <T,>(p: Promise<T>, fallback: T, label: string): Promise<T> => {
          try { return await p; } catch (e) { get().notify(`${label}: ${(e as Error).message}`, 'warn'); return fallback; }
        };
        const prev = get().character;
        const [assets, blueprints, planets, jobs, fit, miningLedger] = await Promise.all([
          tryOr(fetchAssets(id, d), prev.assets, 'Assets'),
          tryOr(fetchBlueprints(id), prev.blueprints, 'Blueprints'),
          tryOr(fetchPlanets(id), prev.planets, 'Planets'),
          tryOr(fetchJobs(id), prev.jobs, 'Industry jobs'),
          tryOr(fetchMiningFit(id, d, get().character.shipTypeId), null, 'Fittings'),
          tryOr(fetchMiningLedger(id), prev.miningLedger ?? [], 'Mining ledger'),
        ]);
        const now = Date.now();
        set({
          character: {
            ...get().character, assets, blueprints, planets, jobs, miningLedger,
            lastSync: { ...get().character.lastSync, assets: now, blueprints: now, planets: now, jobs: now, ledger: now },
          },
          syncing: { ...get().syncing, slow: false },
        });
        if (fit && get().settings.hullId == null) {
          set({ fittingName: fit.name });
          get().setSettings({ minerId: fit.minerId, upgradeId: fit.upgradeId, upgradeCount: fit.upgradeCount || null });
        }
      },

      async refreshPrices(force = false) {
        set({ syncing: { ...get().syncing, prices: true } });
        try {
          const d = gameData();
          const ids = new Set<number>([...d.minerals, ...d.ores.map((o) => o.id), ...d.pi.tier.keys()]);
          // Ice products and moon materials from reprocessing
          for (const out of d.reprocess.values()) out.forEach(([m]) => ids.add(m));
          // Watchlist items
          get().settings.watchlist.forEach((w) => ids.add(w.typeId));
          for (const b of d.blueprints) {
            if (!b.bpoSeeded) continue;
            ids.add(b.product);
            b.mats.forEach(([m]) => ids.add(m));
          }
          const book = await fetchPriceBook(get().settings.hub, [...ids], force);
          set({ prices: book });
        } catch (e) {
          get().notify(`Price refresh failed: ${(e as Error).message}`, 'error');
        } finally {
          set({ syncing: { ...get().syncing, prices: false } });
        }
      },

      async loadHistory(typeIds) {
        const { prices, settings } = get();
        const missing = typeIds.filter((id) => !prices.history[id]);
        if (!missing.length) return;
        set({ syncing: { ...get().syncing, history: true } });
        try {
          const history = await fetchHistory(settings.hub, typeIds, prices.history);
          set({ prices: { ...get().prices, history } });
        } finally {
          set({ syncing: { ...get().syncing, history: false } });
        }
      },

      async loadHubQuotes(typeIds) {
        if (!typeIds.length) return;
        set({ syncing: { ...get().syncing, hubs: true } });
        try {
          const all = await fetchAllHubQuotes(typeIds);
          const merged = { ...get().hubQuotes };
          for (const [hub, q] of Object.entries(all) as [HubId, Record<number, Quote>][]) merged[hub] = { ...(merged[hub] ?? {}), ...q };
          set({ hubQuotes: merged });
        } catch (e) {
          get().notify(`Hub prices: ${(e as Error).message}`, 'warn');
        } finally {
          set({ syncing: { ...get().syncing, hubs: false } });
        }
      },

      setSettings(patch) {
        const hubChanged = patch.hub && patch.hub !== get().settings.hub;
        set({ settings: { ...get().settings, ...patch } });
        if (hubChanged) void get().refreshPrices(true);
      },
      setTab(tab) {
        set({ tab });
        window.history.replaceState({}, '', `#${tab}`);
      },
      setManualAssets(a) {
        set({ manualAssets: a });
      },
      notify(text, tone = 'info') {
        const id = msgId++;
        set({ messages: [...get().messages.slice(-4), { id, text, tone }] });
        if (tone === 'info') setTimeout(() => get().dismiss(id), 8000);
      },
      dismiss(id) {
        set({ messages: get().messages.filter((m) => m.id !== id) });
      },
    }),
    {
      name: 'eic-state',
      version: 1,
      partialize: (s) => ({ settings: s.settings, character: s.character, manualAssets: s.manualAssets }),
      merge: (persisted, current) => {
        const p = persisted as Partial<AppState>;
        return { ...current, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } };
      },
    },
  ),
);
