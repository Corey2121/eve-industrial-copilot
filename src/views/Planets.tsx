import { WatchStar } from '../components/WatchStar';
import { useMemo, useState } from 'react';
import { Badge, Countdown, Empty, Panel, Select, Stat, TypeIcon } from '../components/ui';
import { gameData, typeName } from '../data/gameData';
import { chainFor, maxPlanets, schematicMargins } from '../engine/pi';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { usePlanetReports, usePriceCtx } from '../store/derived';

export default function Planets() {
  const d = gameData();
  const skills = useApp((s) => s.character.skills);
  const session = useApp((s) => s.session);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const reports = usePlanetReports(side);
  const pc = usePriceCtx();
  const margins = useMemo(() => schematicMargins(d, pc), [d, pc]);
  const [tierFilter, setTierFilter] = useState<number | 0>(0);
  const [target, setTarget] = useState<number>(margins.find((m) => m.tier === 2)?.outputTypeId ?? 0);
  const chain = target ? chainFor(d, target) : null;

  const daily = reports.reduce((s, r) => s + r.dailyValue, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Colonies" value={`${reports.length} / ${maxPlanets(skills)}`} sub="active / max (Interplanetary Consolidation)" />
        <Stat label="Output value / day" value={isk(daily)} tone="emerald" sub={`valued at hub ${side} price`} />
        <Stat label="Output value / week" value={isk(daily * 7)} />
        <div className="bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-slate-400 mb-1">Value outputs at</div>
          <Select value={side} onChange={setSide} options={[['buy', 'Buy orders (sell now)'], ['sell', 'Sell orders (list)']]} />
        </div>
      </div>

      {!session && <p className="text-xs text-amber-300">Demo colonies shown — log in to load yours.</p>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {reports.map((r) => (
          <Panel key={r.planet.planetId} title={`${r.planet.name} · ${r.planet.planetType}`} right={<span className="text-xs text-emerald-400">{isk(r.dailyValue)}/day</span>}>
            <div className="text-[11px] text-slate-400 mb-1">Extractors</div>
            {r.extractors.length === 0 ? <p className="text-xs text-slate-500 mb-2">None — this colony only processes imported material.</p> : (
              <table className="eve-table mb-3">
                <tbody>
                  {r.extractors.map((e, i) => {
                    const pctDone = e.expiresAt && e.installedAt ? Math.min(100, Math.max(0, ((Date.now() - e.installedAt) / (e.expiresAt - e.installedAt)) * 100)) : 100;
                    return (
                      <tr key={i}>
                        <td><span className="flex items-center gap-2"><TypeIcon id={e.productTypeId} size={16} />{typeName(e.productTypeId)}</span></td>
                        <td className="num">{num(e.perHour)}/h</td>
                        <td className="w-1/3">
                          <div className="h-1.5 bg-slate-800 rounded"><div className={`h-1.5 rounded ${e.state === 'running' ? 'bg-emerald-500' : e.state === 'soon' ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ width: `${pctDone}%` }} /></div>
                        </td>
                        <td className="num">{e.expiresAt ? <Countdown to={e.expiresAt} /> : <Badge tone="rose">idle</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] text-slate-400 mb-1">Factories</div>
                {r.factories.length === 0 ? <p className="text-xs text-slate-500">None</p> : r.factories.map((f) => (
                  <div key={f.schematicId} className="text-xs flex justify-between"><span>{f.count}× {d.pi.schematics.get(f.schematicId)?.name}</span><span className="text-slate-400">P{d.pi.tier.get(f.outputTypeId)}</span></div>
                ))}
              </div>
              <div>
                <div className="text-[11px] text-slate-400 mb-1">Net output</div>
                {r.finalOutputs.map((o) => (
                  <div key={o.typeId} className="text-xs flex justify-between gap-2"><span className="truncate">{typeName(o.typeId)}</span><span className="text-slate-300 whitespace-nowrap">{num(o.perHour, 1)}/h · {isk(o.dailyValue)}/d</span></div>
                ))}
              </div>
            </div>
            {r.underfed.length > 0 && (
              <p className="text-[11px] text-amber-300 mt-2">
                Factories are short of {r.underfed.map((u) => `${typeName(u.typeId)} (${num(u.supply)}/h of ${num(u.demand)}/h)`).join(', ')} — add extractor heads, shorten cycles, or remove a factory.
              </p>
            )}
          </Panel>
        ))}
        {reports.length === 0 && <Panel><Empty>No colonies found.</Empty></Panel>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel title="What PI products are worth making" className="xl:col-span-2"
          right={<div className="w-32"><Select<number | 0> value={tierFilter} onChange={setTierFilter} options={[[0, 'All tiers'], [1, 'P1'], [2, 'P2'], [3, 'P3'], [4, 'P4']]} /></div>}>
          <div className="overflow-x-auto max-h-[480px]">
            <table className="eve-table">
              <thead><tr><th>Product</th><th>Tier</th><th className="num">Value added / factory-hour</th><th className="num">Profit / hour buying inputs</th><th></th></tr></thead>
              <tbody>
                {margins.filter((m) => !tierFilter || m.tier === tierFilter).slice(0, 60).map((m) => (
                  <tr key={m.schematicId}>
                    <td><span className="flex items-center gap-2"><TypeIcon id={m.outputTypeId} size={16} />{m.name}<WatchStar typeId={m.outputTypeId} /></span></td>
                    <td>P{m.tier}</td>
                    <td className={`num ${m.valueAddedPerHour > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{isk(m.valueAddedPerHour)}</td>
                    <td className={`num ${m.iskPerHourBuyInputs > 0 ? 'text-emerald-400' : 'text-slate-500'}`}>{isk(m.iskPerHourBuyInputs)}</td>
                    <td><button className="eve-btn" onClick={() => setTarget(m.outputTypeId)}>Chain</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">"Value added" compares the product with selling its inputs (what you gain by processing inputs you already make). "Buying inputs" is profit if you import everything.</p>
        </Panel>

        <Panel title="Production chain">
          {chain && target ? (
            <div className="text-xs space-y-2">
              <div className="flex items-center gap-2 text-white font-semibold"><TypeIcon id={target} />{typeName(target)}</div>
              <div className="text-[11px] text-slate-400">Raw resources needed and planet types that have them:</div>
              {chain.p0.map((p) => (
                <div key={p} className="flex justify-between gap-2">
                  <span className="flex items-center gap-2"><TypeIcon id={p} size={16} />{typeName(p)}</span>
                  <span className="text-slate-400 text-right">{chain.planetTypes[p].join(', ')}</span>
                </div>
              ))}
              {(() => {
                const common = Object.keys(d.pi.planetResources).filter((pt) => chain.p0.every((p) => chain.planetTypes[p].includes(pt)));
                return common.length ? <p className="text-emerald-300">Single-planet setup possible on: {common.join(', ')}</p> : <p className="text-amber-300">Needs more than one planet type (import between colonies).</p>;
              })()}
            </div>
          ) : <Empty>Pick a product.</Empty>}
        </Panel>
      </div>
    </div>
  );
}
