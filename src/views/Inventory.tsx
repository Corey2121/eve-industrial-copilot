import { useEffect, useMemo, useState } from 'react';
import { HubCompare } from '../components/HubCompare';
import { Badge, Empty, Panel, Select, Stat, Toggle, TypeIcon } from '../components/ui';
import { WatchStar } from '../components/WatchStar';
import { systemFromLocationName } from '../engine/hubs';
import { gameData, typeName } from '../data/gameData';
import type { AssetStack } from '../engine/types';
import { formatDuration } from '../engine/skills';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useAssets, useInventoryReport, useRankedBuilds } from '../store/derived';

const BEST_LABEL = { sellInstant: 'Sell ore now', sellList: 'List ore', reprocessInstant: 'Reprocess & sell', reprocessList: 'Reprocess & list' };

export default function Inventory() {
  const assets = useAssets();
  const charLocation = useApp((s) => s.character.location);
  const [hubWhat, setHubWhat] = useState<'ore' | 'minerals'>('ore');
  const manual = useApp((s) => s.manualAssets);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const loadHistory = useApp((s) => s.loadHistory);
  const historyLoading = useApp((s) => s.syncing.history);
  const [location, setLocation] = useState<number | 'all'>('all');
  const [pasting, setPasting] = useState(false);
  const report = useInventoryReport(location);
  const filter = useMemo(() => ({ mineralsOnly: true, ownedOnly: settings.ownedBlueprintsOnly, category: 'all', search: '' }), [settings.ownedBlueprintsOnly]);
  const ranked = useRankedBuilds(filter);
  // Market volumes for the most profitable candidates (cached 12h) — the plan only uses builds with known demand.
  const topIds = useMemo(() => ranked.filter((b) => b.canBuild && b.profit > 0).slice(0, 40).map((b) => b.bp.product), [ranked]);
  useEffect(() => { void loadHistory(topIds); }, [topIds, loadHistory]);

  const locations = useMemo(() => {
    const m = new Map<number, string>();
    assets.forEach((a) => m.set(a.locationId, a.locationName ?? `Location ${a.locationId}`));
    return [...m.entries()];
  }, [assets]);

  const fromSystemId = useMemo(() => {
    const d = gameData();
    const stack = assets.find((a) => location === 'all' || a.locationId === location);
    return stack?.systemId ?? systemFromLocationName(d, stack?.locationName) ?? charLocation?.systemId ?? null;
  }, [assets, location, charLocation]);
  const hubItems = useMemo(() => {
    if (hubWhat === 'minerals') return Object.entries(report.pool).filter(([, q]) => q > 0).map(([id, q]) => ({ typeId: +id, qty: q }));
    return [...report.ore.map((v) => ({ typeId: v.ore.id, qty: v.units })), ...report.minerals.map((m) => ({ typeId: m.typeId, qty: m.qty }))];
  }, [report, hubWhat]);

  const t = report.totals;
  const bestSell = Math.max(t.sellOreInstant, t.reprocessInstant, t.bestPerStack);

  return (
    <div className="space-y-4">
      <div className="eve-panel rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
        <span className="text-slate-400">Location</span>
        <div className="w-72">
          <Select<number | 'all'> value={location} onChange={setLocation} options={[['all', 'All locations'], ...locations.map(([id, n]) => [id, n] as [number, string])]} />
        </div>
        <button className="eve-btn" onClick={() => setPasting(true)}>Paste in-game inventory</button>
        {manual && <button className="eve-btn" onClick={() => useApp.getState().setManualAssets(null)}>Use ESI assets again</button>}
        <Toggle checked={settings.ownedBlueprintsOnly} onChange={(v) => setSettings({ ownedBlueprintsOnly: v })} label="Only blueprints I own" />
        <span className="text-slate-500 ml-auto">{num(report.volumeM3)} m³ of ore &amp; minerals</span>
      </div>

      <div className="eve-panel rounded-xl p-4">
        <p className="text-sm text-white">{report.recommendation}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Sell ore into buy orders" value={isk(t.sellOreInstant)} sub="instant, after sales tax" />
        <Stat label="List ore as sell orders" value={isk(t.sellOreList)} sub="patient, after tax + broker" />
        <Stat label="Reprocess & sell minerals" value={isk(t.reprocessInstant)} sub="instant, after refinery tax" />
        <Stat label="Best way per stack" value={isk(t.bestPerStack)} tone="sky" />
        <Stat label="Reprocess & build plan" value={isk(t.buildPlan)} tone={t.buildPlan > bestSell ? 'emerald' : 'white'}
          sub={t.buildPlan > bestSell ? `+${isk(t.buildPlan - bestSell)} vs best sale` : 'no build beats selling'} />
      </div>

      <Panel title="Ore stacks — every way to cash out">
        {report.ore.length === 0 ? <Empty>No ore here. Sync your assets or paste your inventory.</Empty> : (
          <div className="overflow-x-auto">
            <table className="eve-table">
              <thead>
                <tr>
                  <th>Ore</th><th className="num">Units</th><th className="num">Yield</th><th className="num">Break-even yield</th>
                  <th className="num">Sell now</th><th className="num">List</th><th className="num">Reprocess &amp; sell</th><th className="num">Reprocess &amp; list</th><th>Best</th>
                </tr>
              </thead>
              <tbody>
                {report.ore.map((v) => (
                  <tr key={v.ore.id}>
                    <td>
                      <span className="flex items-center gap-2"><TypeIcon id={v.ore.id} />{v.ore.name}<WatchStar typeId={v.ore.id} suggest={{ sellAbove: (v.sellInstant / Math.max(1, v.units)) / 0.92 }} /></span>
                      {v.priceSource === 'compressed' && <span className="text-[10px] text-slate-500">priced as compressed</span>}
                      {v.priceSource === 'none' && <span className="text-[10px] text-rose-400">no market price</span>}
                    </td>
                    <td className="num">{num(v.units)}</td>
                    <td className="num">{(v.yield * 100).toFixed(1)}%</td>
                    <td className="num">
                      {v.breakEvenYield != null ? (
                        <span className={v.yield >= v.breakEvenYield ? 'text-emerald-400' : 'text-slate-400'}>{(v.breakEvenYield * 100).toFixed(1)}%</span>
                      ) : '—'}
                    </td>
                    {(['sellInstant', 'sellList', 'reprocessInstant', 'reprocessList'] as const).map((k) => (
                      <td key={k} className={`num ${v.best === k ? 'text-emerald-400 font-semibold' : ''}`}>{isk(v[k])}</td>
                    ))}
                    <td><Badge tone={v.best.startsWith('reprocess') ? 'emerald' : 'sky'}>{BEST_LABEL[v.best]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-500 mt-2">
              Break-even yield is the refining yield at which reprocessing and selling minerals matches selling the ore. Raise yield with
              Reprocessing / Reprocessing Efficiency / ore processing skills, a Tatara or rigged Athanor, or an RX implant (Settings).
            </p>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel title="Build plan from your minerals" className="xl:col-span-2"
          right={<button className="eve-btn" disabled={historyLoading} onClick={() => void loadHistory(topIds)}>{historyLoading ? 'Loading volumes…' : 'Refresh market volumes'}</button>}>
          {report.plan.lines.length === 0 ? (
            <Empty>No build adds value over selling the minerals right now (or market history is still loading).</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="eve-table">
                <thead><tr><th>Build</th><th className="num">Runs</th><th className="num">Extra profit</th><th className="num">Per run</th><th className="num">Time</th><th className="num">Sold/day</th><th>Limited by</th><th>Blueprint</th></tr></thead>
                <tbody>
                  {report.plan.lines.map((l) => (
                    <tr key={l.econ.bp.bp}>
                      <td><span className="flex items-center gap-2"><TypeIcon id={l.econ.bp.product} />{l.econ.name}</span></td>
                      <td className="num">{num(l.runs)}</td>
                      <td className="num text-emerald-400">{isk(l.profit)}</td>
                      <td className="num">{isk(l.econ.profit)}</td>
                      <td className="num">{formatDuration(l.econ.runSeconds * l.runs)}</td>
                      <td className="num">{num(l.econ.dailyVolume)}</td>
                      <td className="text-slate-400">{l.limitedBy}</td>
                      <td>{l.econ.owned ? <Badge tone="emerald">ME{l.econ.me} owned</Badge> : <Badge tone="amber">BPO {isk(l.econ.bpoCost)}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-500 mt-2">
                "Extra profit" is on top of selling those minerals. Runs are capped at {settings.marketSharePct}% of {settings.sellThroughDays} days of hub volume so
                you don't flood the market. Change these in Settings.
              </p>
            </div>
          )}
          {report.plan.unlocks.length > 0 && (
            <div className="mt-4">
              <h3 className="text-xs font-semibold text-amber-300 mb-1">Buy a little to unlock</h3>
              <ul className="text-xs space-y-1">
                {report.plan.unlocks.map((u) => (
                  <li key={u.econ.bp.bp}>
                    Buy <span className="text-white">{num(u.buyQty)} {typeName(u.mineral)}</span> ({isk(u.buyCost)}) → build {u.runs}× {u.econ.name} for <span className="text-emerald-400">+{isk(u.profit)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="Mineral pool (after reprocessing)">
          <table className="eve-table">
            <thead><tr><th>Mineral</th><th className="num">Units</th><th className="num">Left after plan</th></tr></thead>
            <tbody>
              {gameData().minerals.filter((m) => report.pool[m]).map((m) => (
                <tr key={m}>
                  <td><span className="flex items-center gap-2"><TypeIcon id={m} size={16} />{typeName(m)}</span></td>
                  <td className="num">{num(report.pool[m])}</td>
                  <td className="num text-slate-400">{num(report.plan.leftover[m])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>

      {(report.ore.length > 0 || report.minerals.length > 0) && (
        <Panel title="Sell at another hub?" right={
          <Select<'ore' | 'minerals'> value={hubWhat} onChange={setHubWhat} className="!w-56"
            options={[['ore', 'Ore & minerals as they are'], ['minerals', 'Minerals after reprocessing']]} />
        }>
          <HubCompare items={hubItems} fromSystemId={fromSystemId} label={hubWhat === 'ore' ? 'this ore' : 'these minerals'} />
        </Panel>
      )}

      {pasting && <PasteDialog onClose={() => setPasting(false)} />}
    </div>
  );
}

function PasteDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const parse = () => {
    const d = gameData();
    const stacks = new Map<number, number>();
    for (const line of text.split(/\r?\n/)) {
      const parts = line.split('\t').map((s) => s.trim());
      if (!parts[0]) continue;
      const id = d.typeByName.get(parts[0].toLowerCase());
      if (!id) continue;
      const qty = Number((parts[1] ?? '').replace(/[^0-9]/g, '')) || 1;
      stacks.set(id, (stacks.get(id) ?? 0) + qty);
    }
    if (!stacks.size) { setError('No recognised items. Copy rows from an inventory window (Ctrl+A, Ctrl+C) in list view.'); return; }
    const assets: AssetStack[] = [...stacks].map(([typeId, quantity]) => ({ typeId, quantity, locationId: 0, locationName: 'Pasted inventory' }));
    useApp.getState().setManualAssets(assets);
    onClose();
  };
  return (
    <div className="fixed inset-0 bg-black/70 z-40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="eve-panel rounded-xl p-4 w-full max-w-xl space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-sm font-semibold text-white">Paste in-game inventory</h2>
        <p className="text-xs text-slate-400">In EVE, open your item hangar or ore hold in list view, select all (Ctrl+A), copy (Ctrl+C) and paste here. Ore, minerals and PI items are recognised.</p>
        <textarea className="eve-input w-full h-48 font-mono" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Compressed Plagioclase\t42,000\tPlagioclase\t…'} />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="eve-btn" onClick={onClose}>Cancel</button>
          <button className="eve-btn-primary" onClick={parse}>Analyze</button>
        </div>
      </div>
    </div>
  );
}
