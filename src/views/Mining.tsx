import { useMemo, useState } from 'react';
import { Badge, Field, NumberInput, Panel, Select, Stat, Toggle, TypeIcon } from '../components/ui';
import { WatchStar } from '../components/WatchStar';
import { gameData, type MiningActivity } from '../data/gameData';
import { fetchTelemetry, setWaypoint } from '../esi/character';
import { ACTIVITIES } from '../engine/activities';
import { ACTIVITY_LABEL, minersFor, upgrades } from '../engine/mining';
import { meets } from '../engine/skills';
import { scanSystems, type Telemetry } from '../engine/systems';
import { isk, num } from '../lib/format';
import { fetchMiningLosses, type SystemLosses } from '../market/zkill';
import { useApp } from '../store/app';
import { useCurrentFit, useLedgerSummary, useMiningOptions } from '../store/derived';

const KIND = { ore: 'asteroid', moon: 'moon', ice: 'ice', gas: 'gas' } as const;

export default function Mining() {
  const d = gameData();
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const skills = useApp((s) => s.character.skills);
  const shipTypeId = useApp((s) => s.character.shipTypeId);
  const fittingName = useApp((s) => s.fittingName);
  const fit = useCurrentFit();
  const options = useMiningOptions();
  const activity = settings.miningActivity;

  const hullId = settings.hullId ?? (shipTypeId && d.hullById.has(shipTypeId) ? shipTypeId : null);
  const hull = hullId ? d.hullById.get(hullId) : fit?.hull;
  const miners = hull ? minersFor(d, hull, activity).filter((m) => !/Abyssal/.test(m.name)) : [];
  const ups = upgrades(d, activity);
  const rows = options.filter((o) => o.activity === activity);
  const bestByActivity = ACTIVITIES.map((a) => ({ a, top: options.find((o) => o.activity === a && o.withinRisk && o.iskPerHour > 0) ?? null }));
  const unitLabel = activity === 'ice' ? 'blocks' : 'units';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {bestByActivity.map(({ a, top }) => (
          <button key={a} onClick={() => setSettings({ miningActivity: a, minerId: null, upgradeId: null })}
            className={`text-left rounded-lg px-3 py-2.5 border transition ${activity === a ? 'bg-sky-500/15 border-sky-400' : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'}`}>
            <div className="text-[11px] text-slate-400">{ACTIVITY_LABEL[a]}</div>
            <div className="text-lg font-bold tabular-nums text-emerald-400">{top ? `${isk(top.iskPerHour)}/h` : '—'}</div>
            <div className="text-[11px] text-slate-500 truncate">{top ? `${top.ore.name} · ${top.fit?.hull.name}` : a === 'moon' ? 'needs a moon drill' : 'no usable fit / within risk'}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel title={`Ship & fit — ${ACTIVITY_LABEL[activity]}`} right={fittingName && <Badge tone="sky">ESI fit: {fittingName}</Badge>}>
          <div className="space-y-2.5">
            <Field label="Hull" hint={settings.hullId == null ? (shipTypeId && d.hullById.has(shipTypeId) ? 'Following the ship you are in' : 'Auto: best ship you can fly') : undefined}>
              <Select<number | 0>
                value={settings.hullId ?? 0}
                onChange={(v) => setSettings({ hullId: v || null, minerId: null })}
                options={[[0, 'Auto (current ship / best available)'], ...d.hulls.filter((h) => minersFor(d, h, activity).length).map((h) => [h.id, `${h.name}${meets(skills, h.req) ? '' : ' (can\'t fly yet)'}`] as [number, string])]}
              />
            </Field>
            <Field label={activity === 'ice' ? 'Ice harvester' : activity === 'gas' ? 'Gas harvester' : 'Mining module'}>
              <Select<number | 0>
                value={settings.minerId ?? 0}
                onChange={(v) => setSettings({ minerId: v || null })}
                options={[[0, 'Auto (best usable)'], ...miners.map((m) => [m.id, `${m.name}${meets(skills, m.req) ? '' : ' (skills missing)'}`] as [number, string])]}
              />
            </Field>
            {activity !== 'gas' && (
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Field label={activity === 'ice' ? 'Ice harvester upgrade' : 'Mining upgrade'}>
                    <Select<number | 0> value={settings.upgradeId ?? 0} onChange={(v) => setSettings({ upgradeId: v || null })}
                      options={[[0, 'Auto (best usable)'], ...ups.map((u) => [u.id, u.name] as [number, string])]} />
                  </Field>
                </div>
                <Field label={`Count (max ${hull?.lowSlots ?? 0})`}>
                  <NumberInput value={settings.upgradeCount} min={0} max={hull?.lowSlots} onChange={(v) => setSettings({ upgradeCount: v })} />
                </Field>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field label="Trip overhead (min per hold)" hint="Docking/compressing/hauling time">
                <NumberInput value={settings.tripOverheadMin} step={0.5} onChange={(v) => setSettings({ tripOverheadMin: v ?? 0 })} />
              </Field>
              <Field label="Risk tolerance">
                <Select value={settings.riskTolerance} onChange={(v) => setSettings({ riskTolerance: v })}
                  options={[['low', 'Low (high-sec only)'], ['medium', 'Medium (border 0.5)'], ['high', 'High (low/null/WH)']]} />
              </Field>
            </div>
            {activity === 'moon' && (
              <Toggle checked={settings.moonAccess} onChange={(v) => setSettings({ moonAccess: v })} label="I can mine my corp's moon fractures (count moon ore in the skill plan)" />
            )}
          </div>
        </Panel>

        <div className="xl:col-span-2 space-y-4">
          {fit ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Yield" value={`${num(fit.m3PerHour)} m³/h`} sub={`${fit.minerCount}× ${fit.miner.name}${fit.upgrade ? ` · ${fit.upgradeCount}× ${fit.upgrade.name}` : ''}`} tone="sky" />
              <Stat label="Effective (with trips)" value={`${num(fit.effectiveM3PerHour)} m³/h`} sub={`hold full every ${fit.fillMinutes.toFixed(1)} min`} tone="emerald" />
              <Stat label="Mining hold" value={`${num(fit.holdM3)} m³`} sub={fit.hull.name} />
              <Stat label="Cycle" value={`${fit.cycleSec.toFixed(1)} s`} sub={activity === 'ice' ? `${num(fit.m3PerCycle / 1000, 0)} blocks per cycle` : `${num(fit.m3PerCycle)} m³ per cycle`} />
              {(!fit.canFly || !fit.canFit) && <div className="col-span-full text-xs text-amber-300">You can't use this fit yet — see the Skill Plan tab for the fastest path.</div>}
            </div>
          ) : (
            <p className="text-xs text-amber-300">
              {hull ? `The ${hull.name} can't fit ${ACTIVITY_LABEL[activity].toLowerCase()} modules — pick another hull or Auto.` : `No ${ACTIVITY_LABEL[activity].toLowerCase()} fit you can use yet — check the Skill Plan tab.`}
            </p>
          )}

          <Panel title={`Which ${activity === 'ore' ? 'ore' : ACTIVITY_LABEL[activity].toLowerCase()} pays best for you`}>
            <div className="overflow-x-auto">
              <table className="eve-table">
                <thead><tr><th>{ACTIVITY_LABEL[activity]}</th><th>Where</th><th className="num">ISK / m³</th><th className="num">{unitLabel}/h</th><th className="num">ISK / hour</th><th>Cash out</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.ore.id} className={r.withinRisk ? '' : 'opacity-40'}>
                      <td><span className="flex items-center gap-2"><TypeIcon id={r.ore.id} size={16} />{r.ore.name}<WatchStar typeId={r.ore.compressedId ?? r.ore.id} /></span>
                        {r.activity === 'moon' && <span className="text-[10px] text-slate-500">{r.ore.groupName.replace(' Asteroids', '')}</span>}</td>
                      <td className="text-slate-400">{r.zone.where}{r.zone.note && <span className="text-slate-500"> · {r.zone.note}</span>}{!r.withinRisk && ' · above your risk tolerance'}</td>
                      <td className="num">{num(r.iskPerM3, 0)}</td>
                      <td className="num">{r.unitsPerHour ? num(r.unitsPerHour, activity === 'ice' ? 1 : 0) : '—'}</td>
                      <td className="num text-emerald-400">{r.iskPerHour ? isk(r.iskPerHour) : '—'}</td>
                      <td>{r.how.startsWith('reprocess') ? <Badge tone="emerald">{r.how}</Badge> : <Badge tone="sky">{r.how === 'sell' ? 'sell' : r.how}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p className="text-xs text-slate-500 py-3">No prices yet for these — try ↻ Prices.</p>}
              {activity === 'ice' && <p className="text-[11px] text-slate-500 mt-2">Ice reprocesses into isotopes, heavy water, liquid ozone and strontium (Ice Processing skill). One block is 1,000 m³.</p>}
              {activity === 'gas' && <p className="text-[11px] text-slate-500 mt-2">Gas sells as-is (compress it for hauling). Gas Cloud Harvesting allows one harvester per level.</p>}
            </div>
          </Panel>
        </div>
      </div>

      <LedgerPanel />
      <SystemFinder activity={activity} />
    </div>
  );
}

function LedgerPanel() {
  const summary = useLedgerSummary();
  const session = useApp((s) => s.session);
  const isDemo = useApp((s) => s.character.isDemo);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  if (!summary) {
    return <Panel title="Your mining ledger"><p className="text-xs text-slate-500">{session ? 'No mining recorded in the last 30 days (ESI updates the ledger about every 10 minutes).' : 'Log in to calibrate the planner against what you actually mine.'}</p></Panel>;
  }
  const maxDay = Math.max(...summary.byDay.map((x) => x.isk), 1);
  return (
    <Panel title={`Your mining ledger — last ${summary.windowDays} days${isDemo ? ' (demo)' : ''}`}
      right={<span className="text-[11px] text-slate-500">valued at today's prices, cashed out the best way</span>}>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Stat label="Mined" value={`${num(summary.totalM3)} m³`} sub={`${summary.activeDays} active days`} />
        <Stat label="Worth today" value={isk(summary.totalIsk)} sub={`${num(summary.avgIskPerM3, 0)} ISK/m³ average`} tone="emerald" />
        <Stat label="Real mining time" value={summary.hoursPerWeek != null ? `${summary.hoursPerWeek.toFixed(1)} h/week` : '—'} sub={`planner assumes ${settings.miningHoursPerWeek} h (manual)`} tone="sky" />
        <div className="bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-slate-400 mb-1">Planner mining hours from</div>
          <Select value={settings.miningHoursSource} onChange={(v) => setSettings({ miningHoursSource: v })}
            options={[['manual', `Manual (${settings.miningHoursPerWeek} h/week)`], ['ledger', `Ledger (${summary.hoursPerWeek?.toFixed(1) ?? '—'} h/week)`]]} />
        </div>
      </div>
      {summary.suggestion && (
        <div className="text-xs rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 px-3 py-2 mb-3">
          You mostly mine {summary.suggestion.from}. <b>{summary.suggestion.to.ore.name}</b> ({summary.suggestion.to.zone.where}) pays{' '}
          {summary.suggestion.gainPct.toFixed(0)}% more per m³ within your risk tolerance — about <b>{isk(summary.suggestion.weeklyGain)}</b> more per week at your pace.
        </div>
      )}
      <div className="grid md:grid-cols-3 gap-4 text-[11px]">
        <div>
          <div className="text-slate-400 mb-1">By ore</div>
          {summary.byOre.slice(0, 8).map((o) => (
            <div key={o.typeId} className="flex justify-between gap-2"><span className="flex items-center gap-1.5"><TypeIcon id={o.typeId} size={14} />{o.name}</span><span className="text-slate-400">{num(o.m3)} m³ · {isk(o.isk)}</span></div>
          ))}
        </div>
        <div>
          <div className="text-slate-400 mb-1">By system</div>
          {summary.bySystem.slice(0, 8).map((s) => (
            <div key={s.systemId} className="flex justify-between gap-2"><span>{s.name} <span className={s.sec >= 0.45 ? 'text-emerald-400' : 'text-amber-400'}>{s.sec.toFixed(1)}</span></span><span className="text-slate-400">{isk(s.isk)}</span></div>
          ))}
        </div>
        <div>
          <div className="text-slate-400 mb-1">By day</div>
          <div className="flex items-end gap-0.5 h-20" aria-label="ISK mined per day">
            {summary.byDay.map((x) => (
              <div key={x.date} title={`${x.date}: ${isk(x.isk)}`} className="flex-1 bg-sky-500/60 rounded-t-sm min-w-[3px]" style={{ height: `${Math.max(4, (x.isk / maxDay) * 100)}%` }} />
            ))}
          </div>
          <div className="flex justify-between text-slate-500"><span>{summary.byDay[0]?.date}</span><span>{summary.byDay[summary.byDay.length - 1]?.date}</span></div>
        </div>
      </div>
    </Panel>
  );
}

function SystemFinder({ activity }: { activity: MiningActivity }) {
  const d = gameData();
  const location = useApp((s) => s.character.location);
  const session = useApp((s) => s.session);
  const notify = useApp((s) => s.notify);
  const startName = location ? d.map.names[d.map.indexById.get(location.systemId) ?? 0] : 'Amarr';
  const [origin, setOrigin] = useState(startName);
  const [jumps, setJumps] = useState(5);
  const [filter, setFilter] = useState<'border' | 'highsec' | 'all'>(activity === 'ore' ? 'border' : 'highsec');
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [losses, setLosses] = useState<Map<number, SystemLosses> | null>(null);
  const [loading, setLoading] = useState<'' | 'tel' | 'zkb'>('');

  const originIdx = d.map.indexByName.get(origin.trim().toLowerCase());
  const rows = useMemo(() => (originIdx == null ? [] : scanSystems(d, originIdx, jumps, tel, losses, [KIND[activity]])), [d, originIdx, jumps, tel, losses, activity]);
  const shown = rows.filter((r) => filter === 'all' || (filter === 'highsec' ? r.displaySec >= 0.5 : r.borderHighsec && r.displaySec === 0.5));

  const loadTel = async () => {
    setLoading('tel');
    try { setTel(await fetchTelemetry()); } catch (e) { notify(`Kill/jump data: ${(e as Error).message}`, 'warn'); } finally { setLoading(''); }
  };
  const loadLosses = async () => {
    setLoading('zkb');
    try {
      const regionIds = [...new Set(rows.map((r) => d.map.region[r.index]))].slice(0, 6);
      setLosses(await fetchMiningLosses(regionIds));
    } catch (e) { notify(`zKillboard: ${(e as Error).message}`, 'warn'); } finally { setLoading(''); }
  };

  return (
    <Panel title={`Nearby ${ACTIVITY_LABEL[activity].toLowerCase()} systems`} right={<span className="text-[11px] text-slate-500">Star map is local — instant search</span>}>
      <div className="flex flex-wrap gap-2 items-end mb-3 text-xs">
        <Field label="From system">
          <input className="eve-input w-44" list="sys-names" value={origin} onChange={(e) => setOrigin(e.target.value)} />
        </Field>
        <datalist id="sys-names">{origin.length >= 2 && d.map.names.filter((n) => n.toLowerCase().startsWith(origin.toLowerCase())).slice(0, 20).map((n) => <option key={n} value={n} />)}</datalist>
        <Field label="Max jumps"><NumberInput value={jumps} min={1} max={15} onChange={(v) => setJumps(Math.max(1, Math.min(15, v ?? 5)))} className="w-20" /></Field>
        <Field label="Show">
          <Select value={filter} onChange={setFilter} options={[['border', '0.5 bordering low-sec'], ['highsec', 'All high-sec'], ['all', 'Everything']]} />
        </Field>
        <button className="eve-btn" onClick={loadTel} disabled={!!loading}>{loading === 'tel' ? 'Loading…' : tel ? '↻ Live kills & traffic' : 'Load live kills & traffic'}</button>
        <button className="eve-btn" onClick={loadLosses} disabled={!!loading || !rows.length} title="Mining barges, exhumers, Ventures, Pioneers and expedition frigates lost in the last 7 days (zKillboard)">
          {loading === 'zkb' ? 'Loading…' : losses ? '↻ Gank risk (7 days)' : 'Load gank risk (7 days)'}
        </button>
        {originIdx == null && <span className="text-rose-400">Unknown system</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="eve-table">
          <thead><tr><th>System</th><th>Region</th><th className="num">Jumps</th><th className="num">Sec</th><th>Expected {activity === 'ore' ? 'ores' : 'resources'}</th><th className="num">Mining ships lost (7d)</th><th className="num">PvP kills (1h)</th><th className="num">Ship jumps (1h)</th><th></th></tr></thead>
          <tbody>
            {shown.slice(0, 40).map((r) => (
              <tr key={r.id}>
                <td className="text-white">{r.name}{r.borderHighsec && <Badge tone="amber">border</Badge>}</td>
                <td className="text-slate-400">{r.region}</td>
                <td className="num">{r.jumps}</td>
                <td className={`num ${r.displaySec >= 0.5 ? 'text-emerald-400' : r.displaySec > 0 ? 'text-amber-400' : 'text-rose-400'}`}>{r.displaySec.toFixed(1)}</td>
                <td className="text-slate-300">{r.ores.join(', ') || '—'}</td>
                <td className={`num ${r.miningLosses ? (r.miningLosses >= 3 ? 'text-rose-400 font-semibold' : 'text-amber-300') : ''}`}>{r.miningLosses == null ? '—' : r.miningLosses}</td>
                <td className={`num ${r.shipKills + r.podKills > 0 ? 'text-rose-400' : ''}`}>{tel ? r.shipKills + r.podKills : '—'}</td>
                <td className="num">{tel ? num(r.shipJumps) : '—'}</td>
                <td>
                  <button className="eve-btn" disabled={!session} title={session ? 'Set autopilot destination in your client' : 'Log in to set waypoints'}
                    onClick={async () => { try { await setWaypoint(r.id); notify(`Autopilot set to ${r.name}`); } catch (e) { notify((e as Error).message, 'error'); } }}>
                    Set destination
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="text-xs text-slate-500 py-3">No matching systems — try more jumps or a wider filter.</p>}
        {activity !== 'ore' && <p className="text-[11px] text-slate-500 mt-2">Ice fields, gas sites and moon fractures only exist in some of these systems — this narrows the search by security and region; confirm with your scanner or the in-game map.</p>}
        {losses && <p className="text-[11px] text-slate-500 mt-1">Gank data: zKillboard, mining hulls lost in the last 7 days in the {new Set(rows.map((r) => r.region)).size > 6 ? 'six nearest' : 'nearby'} regions. Systems with losses rank lower.</p>}
      </div>
    </Panel>
  );
}
