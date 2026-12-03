import { useMemo, useState } from 'react';
import { Badge, Field, NumberInput, Panel, Select, Stat, TypeIcon } from '../components/ui';
import { gameData } from '../data/gameData';
import { fetchTelemetry, setWaypoint } from '../esi/character';
import { minersFor, upgrades } from '../engine/mining';
import { RISK_LIMIT, zoneFor } from '../engine/oreZones';
import { baseOres, valueOre } from '../engine/reprocess';
import { meets } from '../engine/skills';
import { scanSystems, type Telemetry } from '../engine/systems';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useCurrentFit, usePriceCtx } from '../store/derived';

export default function Mining() {
  const d = gameData();
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const skills = useApp((s) => s.character.skills);
  const shipTypeId = useApp((s) => s.character.shipTypeId);
  const fittingName = useApp((s) => s.fittingName);
  const fit = useCurrentFit();
  const pc = usePriceCtx();

  const hullId = settings.hullId ?? (shipTypeId && d.hullById.has(shipTypeId) ? shipTypeId : null);
  const hull = hullId ? d.hullById.get(hullId) : fit?.hull;
  const miners = hull ? minersFor(d, hull).filter((m) => !/Abyssal/.test(m.name)) : [];
  const ups = upgrades(d);

  const oreRows = useMemo(() => {
    if (!fit) return [];
    const limit = RISK_LIMIT[settings.riskTolerance];
    return baseOres(d).map((ore) => {
      const z = zoneFor(ore.family);
      const v = valueOre(d, ore, 100_000, skills, settings, pc);
      const best = Math.max(v.sellInstant, v.reprocessInstant, settings.sellMode === 'list' ? Math.max(v.sellList, v.reprocessList) : 0);
      const perM3 = best / (100_000 * ore.vol);
      return { ore, z, perM3, perHour: perM3 * fit.effectiveM3PerHour, reprocess: v.reprocessInstant > v.sellInstant, over: !z || z.risk > limit };
    }).filter((r) => r.z).sort((a, b) => Number(a.over) - Number(b.over) || b.perHour - a.perHour);
  }, [fit, skills, settings, pc, d]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel title="Ship & fit" right={fittingName && <Badge tone="sky">ESI fit: {fittingName}</Badge>}>
          <div className="space-y-2.5">
            <Field label="Hull" hint={settings.hullId == null ? (shipTypeId && d.hullById.has(shipTypeId) ? 'Following the ship you are in' : 'Auto: best ship you can fly') : undefined}>
              <Select<number | 0>
                value={settings.hullId ?? 0}
                onChange={(v) => setSettings({ hullId: v || null, minerId: null })}
                options={[[0, 'Auto (current ship / best available)'], ...d.hulls.map((h) => [h.id, `${h.name}${meets(skills, h.req) ? '' : ' (can\'t fly yet)'}`] as [number, string])]}
              />
            </Field>
            <Field label="Mining module">
              <Select<number | 0>
                value={settings.minerId ?? 0}
                onChange={(v) => setSettings({ minerId: v || null })}
                options={[[0, 'Auto (best usable)'], ...miners.map((m) => [m.id, `${m.name}${meets(skills, m.req) ? '' : ' (skills missing)'}`] as [number, string])]}
              />
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <Field label="Mining upgrade">
                  <Select<number | 0> value={settings.upgradeId ?? 0} onChange={(v) => setSettings({ upgradeId: v || null })}
                    options={[[0, 'Auto (best usable)'], ...ups.map((u) => [u.id, u.name] as [number, string])]} />
                </Field>
              </div>
              <Field label={`Count (max ${hull?.lowSlots ?? 0})`}>
                <NumberInput value={settings.upgradeCount} min={0} max={hull?.lowSlots} onChange={(v) => setSettings({ upgradeCount: v })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Trip overhead (min per hold)" hint="Docking/compressing/hauling time">
                <NumberInput value={settings.tripOverheadMin} step={0.5} onChange={(v) => setSettings({ tripOverheadMin: v ?? 0 })} />
              </Field>
              <Field label="Risk tolerance">
                <Select value={settings.riskTolerance} onChange={(v) => setSettings({ riskTolerance: v })}
                  options={[['low', 'Low (high-sec only)'], ['medium', 'Medium (border 0.5)'], ['high', 'High (low/null)']]} />
              </Field>
            </div>
          </div>
        </Panel>

        <div className="xl:col-span-2 space-y-4">
          {fit ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Yield" value={`${num(fit.m3PerHour)} m³/h`} sub={`${fit.minerCount}× ${fit.miner.name}${fit.upgrade ? ` · ${fit.upgradeCount}× ${fit.upgrade.name}` : ''}`} tone="sky" />
              <Stat label="Effective (with trips)" value={`${num(fit.effectiveM3PerHour)} m³/h`} sub={`hold full every ${fit.fillMinutes.toFixed(1)} min`} tone="emerald" />
              <Stat label="Ore hold" value={`${num(fit.holdM3)} m³`} sub={fit.hull.name} />
              <Stat label="Cycle" value={`${fit.cycleSec.toFixed(1)} s`} sub={`${num(fit.m3PerCycle)} m³ per cycle`} />
              {(!fit.canFly || !fit.canFit) && <div className="col-span-full text-xs text-amber-300">You can't use this fit yet — see the Skill Plan tab for the fastest path.</div>}
            </div>
          ) : <p className="text-xs text-slate-500">No usable mining fit.</p>}

          <Panel title="Which ore pays best for you">
            <div className="overflow-x-auto">
              <table className="eve-table">
                <thead><tr><th>Ore</th><th>Where</th><th className="num">ISK / m³</th><th className="num">ISK / hour</th><th>Cash out</th></tr></thead>
                <tbody>
                  {oreRows.map((r) => (
                    <tr key={r.ore.id} className={r.over ? 'opacity-40' : ''}>
                      <td><span className="flex items-center gap-2"><TypeIcon id={r.ore.id} size={16} />{r.ore.name}</span></td>
                      <td className="text-slate-400">{r.z!.where}{r.over && ' · above your risk tolerance'}</td>
                      <td className="num">{num(r.perM3, 0)}</td>
                      <td className="num text-emerald-400">{isk(r.perHour)}</td>
                      <td>{r.reprocess ? <Badge tone="emerald">reprocess</Badge> : <Badge tone="sky">sell ore</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>

      <SystemFinder />
    </div>
  );
}

function SystemFinder() {
  const d = gameData();
  const location = useApp((s) => s.character.location);
  const session = useApp((s) => s.session);
  const notify = useApp((s) => s.notify);
  const startName = location ? d.map.names[d.map.indexById.get(location.systemId) ?? 0] : 'Amarr';
  const [origin, setOrigin] = useState(startName);
  const [jumps, setJumps] = useState(5);
  const [filter, setFilter] = useState<'border' | 'highsec' | 'all'>('border');
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [loadingTel, setLoadingTel] = useState(false);

  const originIdx = d.map.indexByName.get(origin.trim().toLowerCase());
  const rows = useMemo(() => (originIdx == null ? [] : scanSystems(d, originIdx, jumps, tel)), [d, originIdx, jumps, tel]);
  const shown = rows.filter((r) => filter === 'all' || (filter === 'highsec' ? r.displaySec >= 0.5 : r.borderHighsec && r.displaySec === 0.5));

  const loadTel = async () => {
    setLoadingTel(true);
    try { setTel(await fetchTelemetry()); } catch (e) { notify(`Kill/jump data: ${(e as Error).message}`, 'warn'); } finally { setLoadingTel(false); }
  };

  return (
    <Panel title="Nearby mining systems" right={<span className="text-[11px] text-slate-500">Star map is local — instant search</span>}>
      <div className="flex flex-wrap gap-2 items-end mb-3 text-xs">
        <Field label="From system">
          <input className="eve-input w-44" list="sys-names" value={origin} onChange={(e) => setOrigin(e.target.value)} />
        </Field>
        <datalist id="sys-names">{origin.length >= 2 && d.map.names.filter((n) => n.toLowerCase().startsWith(origin.toLowerCase())).slice(0, 20).map((n) => <option key={n} value={n} />)}</datalist>
        <Field label="Max jumps"><NumberInput value={jumps} min={1} max={15} onChange={(v) => setJumps(Math.max(1, Math.min(15, v ?? 5)))} className="w-20" /></Field>
        <Field label="Show">
          <Select value={filter} onChange={setFilter} options={[['border', '0.5 bordering low-sec'], ['highsec', 'All high-sec'], ['all', 'Everything']]} />
        </Field>
        <button className="eve-btn" onClick={loadTel} disabled={loadingTel}>{loadingTel ? 'Loading…' : tel ? '↻ Live kills & traffic' : 'Load live kills & traffic'}</button>
        {originIdx == null && <span className="text-rose-400">Unknown system</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="eve-table">
          <thead><tr><th>System</th><th>Region</th><th className="num">Jumps</th><th className="num">Sec</th><th>Expected ores</th><th className="num">PvP kills (1h)</th><th className="num">Ship jumps (1h)</th><th></th></tr></thead>
          <tbody>
            {shown.slice(0, 40).map((r) => (
              <tr key={r.id}>
                <td className="text-white">{r.name}{r.borderHighsec && <Badge tone="amber">border</Badge>}</td>
                <td className="text-slate-400">{r.region}</td>
                <td className="num">{r.jumps}</td>
                <td className={`num ${r.displaySec >= 0.5 ? 'text-emerald-400' : r.displaySec > 0 ? 'text-amber-400' : 'text-rose-400'}`}>{r.displaySec.toFixed(1)}</td>
                <td className="text-slate-300">{r.ores.join(', ') || '—'}</td>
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
      </div>
    </Panel>
  );
}
