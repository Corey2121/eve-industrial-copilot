import { useEffect, useState } from 'react';
import { useAlerts } from './store/derived';
import { deliver } from './lib/notify';
import { useApp, type Tab } from './store/app';
import { ago } from './lib/format';
import { missingScopes } from './esi/auth';
import { HUBS } from './engine/types';
import Today from './views/Today';
import Inventory from './views/Inventory';
import Mining from './views/Mining';
import Industry from './views/Industry';
import Market from './views/Market';
import Planets from './views/Planets';
import SkillsView from './views/Skills';
import SettingsView from './views/Settings';

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'inventory', label: 'Ore & Inventory' },
  { id: 'mining', label: 'Mining' },
  { id: 'industry', label: 'Manufacturing' },
  { id: 'market', label: 'Market & Wallet' },
  { id: 'planets', label: 'Planets' },
  { id: 'skills', label: 'Skill Plan' },
  { id: 'settings', label: 'Settings' },
];

export default function App() {
  const { ready, loadError, init, tab, setTab, character, session, syncing, prices, settings, messages, dismiss } = useApp();

  useEffect(() => { void init(); }, [init]);

  // Background refresh: character every 15 min, assets/planets hourly, prices every 15 min.
  useEffect(() => {
    if (!ready) return;
    const fast = setInterval(() => void useApp.getState().syncFast(), 15 * 60e3);
    const slow = setInterval(() => void useApp.getState().syncSlow(), 60 * 60e3);
    const px = setInterval(() => void useApp.getState().refreshPrices(), 15 * 60e3);
    const onFocus = () => {
      const s = useApp.getState();
      if (Date.now() - (s.character.lastSync.skills ?? 0) > 5 * 60e3) void s.syncFast();
    };
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(fast); clearInterval(slow); clearInterval(px); window.removeEventListener('focus', onFocus); };
  }, [ready]);

  if (loadError) {
    return <div className="p-8 text-rose-300 text-sm">Could not start: {loadError}</div>;
  }
  if (!ready) {
    return <div className="p-8 text-slate-400 text-sm">Loading game data…</div>;
  }

  const anySync = Object.values(syncing).some(Boolean);
  const scopesMissing = missingScopes(session);

  return (
    <div className="min-h-screen p-3 md:p-5 max-w-[1700px] mx-auto space-y-4">
      <header className="eve-panel rounded-xl p-3 md:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={`https://images.evetech.net/characters/${character.id || 1}/portrait?size=64`}
            alt="" className="w-11 h-11 rounded-lg border border-sky-400/40"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold text-white tracking-tight">EVE Industrial Copilot</h1>
              {session
                ? <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Live: {character.name}</span>
                : <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">Demo data</span>}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Prices {HUBS[settings.hub].name} {ago(prices.fetchedAt)} · Skills {ago(character.lastSync.skills)} · Assets {ago(character.lastSync.assets)}
              {anySync && <span className="text-sky-300"> · syncing…</span>}
            </p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {session && <button className="eve-btn" onClick={() => { void useApp.getState().syncFast(); void useApp.getState().syncSlow(); }} disabled={anySync}>↻ Sync character</button>}
          <button className="eve-btn" onClick={() => void useApp.getState().refreshPrices(true)} disabled={syncing.prices}>↻ Prices</button>
          {!session && <button className="eve-btn-primary" onClick={() => setTab('settings')}>Log in with EVE SSO</button>}
        </div>
      </header>

      <nav className="flex gap-1 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.id} onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition ${
              tab === t.id ? 'bg-sky-500/20 border-sky-400 text-sky-200' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {session && scopesMissing.length > 0 && (
        <div className="text-xs rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 px-3 py-2">
          Your login is missing {scopesMissing.length} permission(s) this version uses ({scopesMissing.join(', ')}). Add them to your
          application at developers.eveonline.com, then log in again from Settings.
        </div>
      )}

      <div className="fixed bottom-3 right-3 z-50 space-y-2 max-w-sm">
        {messages.map((m) => (
          <div key={m.id} className={`text-xs rounded-lg px-3 py-2 shadow-lg border flex gap-2 items-start ${
            m.tone === 'error' ? 'bg-rose-950 border-rose-700 text-rose-100' : m.tone === 'warn' ? 'bg-amber-950 border-amber-700 text-amber-100' : 'bg-slate-900 border-sky-700 text-sky-100'
          }`}>
            <span className="flex-1">{m.text}</span>
            <button onClick={() => dismiss(m.id)} className="opacity-60 hover:opacity-100">✕</button>
          </div>
        ))}
      </div>

      <AlertNotifier />
      <main>
        {tab === 'today' && <Today />}
        {tab === 'inventory' && <Inventory />}
        {tab === 'mining' && <Mining />}
        {tab === 'industry' && <Industry />}
        {tab === 'market' && <Market />}
        {tab === 'planets' && <Planets />}
        {tab === 'skills' && <SkillsView />}
        {tab === 'settings' && <SettingsView />}
      </main>

      <footer className="text-[10px] text-slate-600 text-center pt-4">
        Static data generated {new Date(useAppData().generatedAt).toLocaleDateString()} · Prices: Fuzzwork Market (hub percentile) + ESI · Not affiliated with CCP Games.
      </footer>
    </div>
  );
}

/** Checks alerts every minute; shows new ones as toasts and (if enabled) browser notifications. */
function AlertNotifier() {
  const alerts = useAlerts();
  const enabled = useApp((s) => s.settings.notifications.enabled);
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60e3);
    return () => clearInterval(t);
  }, []);
  const sig = alerts.map((a) => a.key).join('|');
  useEffect(() => {
    void deliver(alerts, enabled).then((fresh) => {
      for (const a of fresh.slice(0, 3)) useApp.getState().notify(`${a.title}: ${a.body}`, 'info');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, enabled]);
  return null;
}

import { gameData } from './data/gameData';
function useAppData() {
  return gameData().meta;
}
