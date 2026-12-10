import { useState } from 'react';
import { Field, NumberInput, Panel, Select, Sparkline, Toggle } from '../components/ui';
import { gameData, typeName } from '../data/gameData';
import { WATCH_LABEL } from '../engine/watch';
import { notificationPermission, requestNotifications } from '../lib/notify';
import { isk } from '../lib/format';
import { getClientId, redirectUri, SCOPES } from '../esi/auth';
import { refineryBase } from '../engine/reprocess';
import { DEFAULT_SETTINGS, HUBS, type HubId, type Rig, type Settings, type Space } from '../engine/types';
import { useApp } from '../store/app';
import { useCostIndex, useFees, useWatchStatus } from '../store/derived';

const SPACE: [Space, string][] = [['hs', 'High-sec'], ['ls', 'Low-sec'], ['ns', 'Null-sec / WH']];
const RIG: [Rig, string][] = [['none', 'No rig'], ['t1', 'T1 rig'], ['t2', 'T2 rig']];

export default function SettingsView() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const session = useApp((s) => s.session);
  const login = useApp((s) => s.login);
  const logout = useApp((s) => s.logout);
  const [clientId, setClientId] = useState(getClientId());
  const f = useFees();
  const ci = useCostIndex();
  const r = settings.refinery, fac = settings.factory;
  const setR = (p: Partial<Settings['refinery']>) => setSettings({ refinery: { ...r, ...p } });
  const setF = (p: Partial<Settings['factory']>) => setSettings({ factory: { ...fac, ...p } });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
      <Panel title="EVE login">
        {session ? (
          <div className="space-y-2 text-xs">
            <p>Logged in as <span className="text-white font-semibold">{session.characterName}</span>. Tokens refresh automatically.</p>
            <div className="flex gap-2">
              <button className="eve-btn" onClick={() => login(session.clientId)}>Re-authorize (new permissions)</button>
              <button className="eve-btn" onClick={logout}>Log out</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <Field label="Application Client ID" hint="From developers.eveonline.com → your application">
              <input className="eve-input w-full" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="e.g. 3f1c…" />
            </Field>
            <button className="eve-btn-primary" disabled={!clientId.trim()} onClick={() => login(clientId)}>Log in with EVE SSO</button>
          </div>
        )}
        <details className="mt-3 text-[11px] text-slate-400">
          <summary className="cursor-pointer text-slate-300">Application setup</summary>
          <p className="mt-1">Callback URL must be exactly:</p>
          <code className="block bg-slate-900 p-1.5 rounded break-all text-sky-300">{redirectUri()}</code>
          <p className="mt-1">Enable these scopes:</p>
          <code className="block bg-slate-900 p-1.5 rounded break-all">{SCOPES.join(' ')}</code>
        </details>
      </Panel>

      <Panel title="Market & fees">
        <div className="space-y-2.5">
          <Field label="Trade hub">
            <Select<HubId> value={settings.hub} onChange={(v) => setSettings({ hub: v })} options={Object.entries(HUBS).map(([k, h]) => [k as HubId, h.name])} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Base sales tax %" hint={`You pay ${(f.salesTax * 100).toFixed(2)}% (Accounting)`}>
              <NumberInput value={settings.salesTaxBasePct} step={0.1} onChange={(v) => setSettings({ salesTaxBasePct: v ?? 7.5 })} />
            </Field>
            <Field label="Base broker fee %" hint={`You pay ${(f.brokerFee * 100).toFixed(2)}% (Broker Relations)`}>
              <NumberInput value={settings.brokerFeeBasePct} step={0.1} onChange={(v) => setSettings({ brokerFeeBasePct: v ?? 3 })} />
            </Field>
          </div>
          <Field label="Structure broker fee % (blank = NPC station)">
            <NumberInput value={settings.brokerFeeOverridePct} step={0.1} onChange={(v) => setSettings({ brokerFeeOverridePct: v })} />
          </Field>
          <Field label="How you usually sell">
            <Select value={settings.sellMode} onChange={(v) => setSettings({ sellMode: v })} options={[['instant', 'Sell into buy orders (instant)'], ['list', 'List sell orders (patient)']]} />
          </Field>
        </div>
      </Panel>

      <Panel title="Refinery">
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Structure"><Select value={r.kind} onChange={(v) => setR({ kind: v })} options={[['npc', 'NPC station'], ['athanor', 'Athanor'], ['tatara', 'Tatara']]} /></Field>
            <Field label="Rig"><Select value={r.rig} onChange={(v) => setR({ rig: v })} options={RIG} /></Field>
            <Field label="Space"><Select value={r.space} onChange={(v) => setR({ space: v })} options={SPACE} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Base yield override %"><NumberInput value={r.overrideBasePct} step={0.1} onChange={(v) => setR({ overrideBasePct: v })} /></Field>
            <Field label="Refinery tax %"><NumberInput value={r.taxPct} step={0.5} onChange={(v) => setR({ taxPct: v ?? 0 })} /></Field>
            <Field label="Implant"><Select<number> value={r.implantPct} onChange={(v) => setR({ implantPct: v })} options={[[0, 'None'], [1, 'RX-801 (1%)'], [2, 'RX-802 (2%)'], [4, 'RX-804 (4%)']]} /></Field>
          </div>
          <p className="text-[11px] text-slate-400">Facility base yield: <span className="text-white">{(refineryBase(r) * 100).toFixed(2)}%</span> before skills.</p>
        </div>
      </Panel>

      <Panel title="Factory">
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Structure"><Select value={fac.kind} onChange={(v) => setF({ kind: v })} options={[['npc', 'NPC station'], ['raitaru', 'Raitaru'], ['azbel', 'Azbel'], ['sotiyo', 'Sotiyo']]} /></Field>
            <Field label="ME rig"><Select value={fac.meRig} onChange={(v) => setF({ meRig: v })} options={RIG} /></Field>
            <Field label="Space"><Select value={fac.space} onChange={(v) => setF({ space: v })} options={SPACE} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Factory system" hint={`Cost index ${(ci.index * 100).toFixed(2)}%${ci.known ? ' (live)' : ''}`}>
              <input className="eve-input w-full" list="fac-sys" value={fac.systemName} onChange={(e) => setF({ systemName: e.target.value })} placeholder="Defaults to your location" />
            </Field>
            <datalist id="fac-sys">{fac.systemName.length >= 2 && gameData().map.names.filter((n) => n.toLowerCase().startsWith(fac.systemName.toLowerCase())).slice(0, 15).map((n) => <option key={n} value={n} />)}</datalist>
            <Field label="Facility tax %"><NumberInput value={fac.facilityTaxPct} step={0.25} onChange={(v) => setF({ facilityTaxPct: v ?? 0 })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="ME for unowned blueprints"><NumberInput value={settings.defaultMe} min={0} max={10} onChange={(v) => setSettings({ defaultMe: v ?? 0 })} /></Field>
            <Field label="TE for unowned blueprints"><NumberInput value={settings.defaultTe} min={0} max={20} onChange={(v) => setSettings({ defaultTe: v ?? 0 })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Your share of daily volume %" hint="Caps build plans so you don't flood the market"><NumberInput value={settings.marketSharePct} onChange={(v) => setSettings({ marketSharePct: v ?? 10 })} /></Field>
            <Field label="Days of sales to plan for"><NumberInput value={settings.sellThroughDays} onChange={(v) => setSettings({ sellThroughDays: v ?? 7 })} /></Field>
          </div>
        </div>
      </Panel>

      <Panel title="Planner">
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Mining hours / week"><NumberInput value={settings.miningHoursPerWeek} onChange={(v) => setSettings({ miningHoursPerWeek: v ?? 0 })} /></Field>
            <Field label="Job hours / slot / week"><NumberInput value={settings.mfgSlotHoursPerWeek} onChange={(v) => setSettings({ mfgSlotHoursPerWeek: v ?? 0 })} /></Field>
          </div>
          <Field label="Blueprint payback (weeks)" hint="Blueprints you don't own are charged their price spread over this many weeks in the weekly estimate">
            <NumberInput value={settings.bpoPaybackWeeks} onChange={(v) => setSettings({ bpoPaybackWeeks: Math.max(1, v ?? 4) })} />
          </Field>
          <Field label="PI value per planet / week (blank = measured from your colonies)">
            <NumberInput value={settings.piWeeklyIskPerPlanet} step={1_000_000} onChange={(v) => setSettings({ piWeeklyIskPerPlanet: v })} />
          </Field>
        </div>
      </Panel>

      <AlertsPanel />
      <WatchlistPanel />

      <Panel title="Data">
        <div className="text-xs space-y-2 text-slate-400">
          <p>Static game data generated {new Date(gameData().meta.generatedAt).toLocaleString()} ({gameData().meta.counts.blueprints} blueprints, {gameData().meta.counts.systems} systems). Regenerate after a game patch with <code className="text-sky-300">npm run data -- --fresh</code>.</p>
          <button className="eve-btn" onClick={() => { if (confirm('Reset all settings to defaults? (Your watchlist is kept.)')) setSettings({ ...DEFAULT_SETTINGS, watchlist: settings.watchlist }); }}>Reset settings</button>
        </div>
      </Panel>
    </div>
  );
}

function AlertsPanel() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const notify = useApp((s) => s.notify);
  const [perm, setPerm] = useState(notificationPermission());
  const n = settings.notifications;
  const setN = (p: Partial<Settings['notifications']>) => setSettings({ notifications: { ...n, ...p } });
  const enable = async (on: boolean) => {
    if (on && perm !== 'granted') {
      const p = await requestNotifications();
      setPerm(p);
      if (p !== 'granted') { notify(p === 'unsupported' ? 'This browser does not support notifications.' : 'Notifications were blocked — allow them for this site in your browser settings.', 'warn'); return; }
    }
    setN({ enabled: on });
  };
  return (
    <Panel title="Alerts & notifications">
      <div className="space-y-2.5 text-xs">
        <Toggle checked={n.enabled && perm === 'granted'} onChange={(v) => void enable(v)} label="Browser notifications" />
        <div className="grid grid-cols-2 gap-2 pl-1">
          <Toggle checked={n.extractors} onChange={(v) => setN({ extractors: v })} label="PI extractor ending / stopped" />
          <Toggle checked={n.skills} onChange={(v) => setN({ skills: v })} label="Skill finished" />
          <Toggle checked={n.jobs} onChange={(v) => setN({ jobs: v })} label="Industry job ready" />
          <Toggle checked={n.watchlist} onChange={(v) => setN({ watchlist: v })} label="Watchlist price hit" />
          <Toggle checked={n.orders} onChange={(v) => setN({ orders: v })} label="Market order undercut / outbid" />
        </div>
        <p className="text-[11px] text-slate-500">
          Alerts are checked every minute while the app is open — a background tab or the installed app window is fine, but nothing fires
          once it's closed (there's no server). Install it from your browser's menu ("Install app" / "Add to Home Screen") to keep it handy.
          With notifications off you still get the same alerts as in-app messages.
        </p>
        {perm === 'denied' && <p className="text-[11px] text-amber-300">Notifications are blocked for this site in your browser.</p>}
      </div>
    </Panel>
  );
}

function WatchlistPanel() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const status = useWatchStatus();
  return (
    <Panel title="Price watchlist">
      {status.length === 0 ? (
        <p className="text-xs text-slate-500">Nothing watched yet. Click ☆ next to an item in the Manufacturing, Ore & Inventory, Mining or Planets tables to add an alert.</p>
      ) : (
        <table className="eve-table">
          <thead><tr><th>Item</th><th>Alert when</th><th className="num">Now</th><th>30d</th><th></th></tr></thead>
          <tbody>
            {status.map((w) => (
              <tr key={w.rule.id} className={w.triggered ? 'bg-emerald-500/10' : ''}>
                <td>{typeName(w.rule.typeId)}</td>
                <td className="text-slate-400">{WATCH_LABEL[w.rule.kind]} {w.rule.kind === 'marginAbove' ? `${w.rule.value}%` : isk(w.rule.value)}</td>
                <td className={`num ${w.triggered ? 'text-emerald-400 font-semibold' : ''}`}>{w.current == null ? '—' : w.rule.kind === 'marginAbove' ? `${w.current.toFixed(0)}%` : isk(w.current)}</td>
                <td><Sparkline values={w.series} width={64} height={16} /></td>
                <td><button className="text-rose-300 text-[11px]" onClick={() => setSettings({ watchlist: settings.watchlist.filter((r) => r.id !== w.rule.id) })}>remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
