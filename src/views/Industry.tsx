import { Fragment, useEffect, useMemo, useState } from 'react';
import { HubCompare } from '../components/HubCompare';
import { Badge, Empty, Panel, Select, Sparkline, Toggle, TypeIcon } from '../components/ui';
import { WatchStar } from '../components/WatchStar';
import type { BuildEconomics } from '../engine/manufacturing';
import { researchPlan } from '../engine/research';
import { gameData, typeName } from '../data/gameData';
import { paybackWeeks, slots } from '../engine/manufacturing';
import { formatDuration, stepLabel } from '../engine/skills';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useCostIndex, useFactoryCtx, useRankedBuilds } from '../store/derived';
import { lvl, SKILL } from '../engine/skills';

type Sort = 'iskPerHour' | 'profit' | 'marginPct' | 'dailyVolume';

export default function Industry() {
  const d = gameData();
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const skills = useApp((s) => s.character.skills);
  const jobs = useApp((s) => s.character.jobs);
  const loadHistory = useApp((s) => s.loadHistory);
  const historyLoading = useApp((s) => s.syncing.history);
  const ci = useCostIndex();
  const prices = useApp((s) => s.prices);
  const [mineralsOnly, setMineralsOnly] = useState(true);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [hideIlliquid, setHideIlliquid] = useState(true);
  const [onlyBuildable, setOnlyBuildable] = useState(true);
  const [sort, setSort] = useState<Sort>('iskPerHour');
  const [open, setOpen] = useState<number | null>(null);

  const filter = useMemo(() => ({ mineralsOnly, ownedOnly: settings.ownedBlueprintsOnly, category, search }), [mineralsOnly, settings.ownedBlueprintsOnly, category, search]);
  const ranked = useRankedBuilds(filter);
  const fctx = useFactoryCtx();
  const categories = useMemo(() => [...new Set(d.blueprints.map((b) => b.cat))].sort(), [d]);

  const topIds = useMemo(() => ranked.filter((b) => b.profit > 0).slice(0, 60).map((b) => b.bp.product), [ranked]);
  useEffect(() => { void loadHistory(topIds); }, [topIds, loadHistory]);

  const rows = ranked
    .filter((b) => !onlyBuildable || b.canBuild)
    .filter((b) => !hideIlliquid || b.dailyVolume == null || b.dailyVolume * (settings.marketSharePct / 100) >= b.bp.qty)
    .sort((a, b) => ((b[sort] ?? -Infinity) as number) - ((a[sort] ?? -Infinity) as number))
    .slice(0, 100);

  return (
    <div className="space-y-4">
      <div className="eve-panel rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
        <input className="eve-input w-48" placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="w-40"><Select value={category} onChange={setCategory} options={[['all', 'All categories'], ...categories.map((c) => [c, c] as [string, string])]} /></div>
        <div className="w-44"><Select value={settings.sellMode} onChange={(v) => setSettings({ sellMode: v })} options={[['instant', 'Sell into buy orders'], ['list', 'List sell orders']]} /></div>
        <Toggle checked={mineralsOnly} onChange={setMineralsOnly} label="Minerals-only inputs" />
        <Toggle checked={settings.ownedBlueprintsOnly} onChange={(v) => setSettings({ ownedBlueprintsOnly: v })} label="Blueprints I own" />
        <Toggle checked={onlyBuildable} onChange={setOnlyBuildable} label="I have the skills" />
        <Toggle checked={hideIlliquid} onChange={setHideIlliquid} label="Hide items that barely sell" />
        <span className="ml-auto text-slate-400">
          {slots(skills)} slots · cost index {(ci.index * 100).toFixed(2)}%{ci.known ? '' : ' (default)'} · {settings.factory.kind}
          {historyLoading && <span className="text-sky-300"> · loading volumes…</span>}
        </span>
      </div>

      <Panel title={`Builds ranked live from ${d.blueprints.filter((b) => b.bpoSeeded).length.toLocaleString()} blueprints`}>
        {rows.length === 0 ? <Empty>No profitable builds match these filters at current prices.</Empty> : (
          <div className="overflow-x-auto">
            <table className="eve-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <SortTh label="ISK/hr/slot" k="iskPerHour" sort={sort} setSort={setSort} />
                  <SortTh label="Profit/run" k="profit" sort={sort} setSort={setSort} />
                  <SortTh label="Margin" k="marginPct" sort={sort} setSort={setSort} />
                  <SortTh label="Sold/day" k="dailyVolume" sort={sort} setSort={setSort} />
                  <th className="num">7d vs 30d</th><th className="num">Run time</th><th>Blueprint</th><th>Skills</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <Fragment key={b.bp.bp}>
                    <tr className="cursor-pointer hover:bg-slate-800/40" onClick={() => setOpen(open === b.bp.bp ? null : b.bp.bp)}>
                      <td><span className="flex items-center gap-2"><TypeIcon id={b.bp.product} />{b.name}{b.bp.qty > 1 && <span className="text-slate-500">×{b.bp.qty}</span>}<WatchStar typeId={b.bp.product} kinds={['marginAbove', 'sellAbove', 'buyBelow']} suggest={{ marginAbove: Math.max(5, Math.round(b.marginPct * 1.2)) }} /></span><span className="text-[10px] text-slate-500">{b.bp.group}</span></td>
                      <td className={`num ${b.iskPerHour > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{isk(b.iskPerHour)}</td>
                      <td className="num">{isk(b.profit)}</td>
                      <td className="num">{b.marginPct.toFixed(0)}%</td>
                      <td className="num">{b.dailyVolume == null ? '…' : num(b.dailyVolume)}</td>
                      <td className={`num ${b.trendPct == null ? '' : b.trendPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}><Sparkline values={prices.history[b.bp.product]?.series} width={56} height={16} /> {b.trendPct == null ? '—' : `${b.trendPct >= 0 ? '+' : ''}${b.trendPct.toFixed(1)}%`}</td>
                      <td className="num">{formatDuration(b.runSeconds)}</td>
                      <td>{b.owned ? <Badge tone="emerald">{b.owned.runs === -1 ? 'BPO' : `BPC ${b.owned.runs}r`} ME{b.me}</Badge> : <BuyBadge cost={b.bpoCost} weeks={paybackWeeks(b, fctx)} target={settings.bpoPaybackWeeks} />}</td>
                      <td>{b.canBuild ? <Badge tone="emerald">ok</Badge> : <Badge tone="rose">{b.missingSkills.length} missing</Badge>}</td>
                    </tr>
                    {open === b.bp.bp && (
                      <tr>
                        <td colSpan={9} className="bg-slate-900/60">
                          <div className="grid md:grid-cols-3 gap-4 py-2">
                            <div>
                              <div className="text-[11px] text-slate-400 mb-1">Materials per run (ME{b.me})</div>
                              {b.materials.map((m) => (
                                <div key={m.typeId} className="flex justify-between text-[11px]"><span>{num(m.qty)} {typeName(m.typeId)}</span><span className="text-slate-400">{isk(m.qty * m.unitCost)}</span></div>
                              ))}
                            </div>
                            <div className="text-[11px] space-y-0.5">
                              <div className="flex justify-between"><span>Materials</span><span>{isk(b.materialCost)}</span></div>
                              <div className="flex justify-between"><span>Job cost (index + tax + SCC)</span><span>{isk(b.jobCost)}</span></div>
                              <div className="flex justify-between"><span>Revenue after fees</span><span>{isk(b.revenue)}</span></div>
                              <div className="flex justify-between font-semibold"><span>Profit per run</span><span className="text-emerald-400">{isk(b.profit)}</span></div>
                              {b.maxRunsForMarket != null && <div className="text-slate-500 pt-1">Market supports ~{num(b.maxRunsForMarket)} runs per {settings.sellThroughDays} days at {settings.marketSharePct}% share</div>}
                              {b.bpoCost != null && b.profit > 0 && <div className="text-slate-500">BPO pays for itself after {num(Math.ceil(b.bpoCost / b.profit))} runs</div>}
                            </div>
                            <div className="text-[11px]">
                              <div className="text-slate-400 mb-1">Required skills</div>
                              {b.bp.skills.map((s) => <div key={s[0]} className={b.missingSkills.some((m) => m[0] === s[0]) ? 'text-rose-300' : 'text-slate-300'}>{stepLabel(d, s)}</div>)}
                              {b.bp.skills.length === 0 && <div className="text-slate-500">None</div>}
                            </div>
                          </div>
                          <ResearchPayback econ={b} researchIndex={ci.researchIndex} />
                          <details className="mt-2">
                            <summary className="text-[11px] text-sky-300 cursor-pointer">Where to sell {b.name}? (hub comparison)</summary>
                            <div className="pt-2"><HubCompare items={[{ typeId: b.bp.product, qty: b.bp.qty * Math.max(1, Math.min(b.maxRunsForMarket ?? 10, 50)) }]} fromSystemId={ci.systemId} label={b.name} /></div>
                          </details>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-500 mt-2">
              Minerals are valued at what you'd get selling them, so profit is extra ISK compared to just selling your refined minerals. Other inputs are valued at hub sell price.
              Click a row for the breakdown.
            </p>
          </div>
        )}
      </Panel>

      <Panel title="Your industry jobs">
        {jobs.length === 0 ? <Empty>No active jobs (or not logged in).</Empty> : (
          <table className="eve-table">
            <thead><tr><th>Product</th><th className="num">Runs</th><th>Status</th><th className="num">Ends</th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.jobId}>
                  <td>{typeName(j.productTypeId ?? j.blueprintTypeId)}</td>
                  <td className="num">{j.runs}</td>
                  <td>{Date.parse(j.endDate) < Date.now() && j.status === 'active' ? <Badge tone="emerald">ready</Badge> : <Badge>{j.status}</Badge>}</td>
                  <td className="num">{new Date(j.endDate).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function ResearchPayback({ econ, researchIndex }: { econ: BuildEconomics; researchIndex: number }) {
  const d = gameData();
  const settings = useApp((s) => s.settings);
  const skills = useApp((s) => s.character.skills);
  const prices = useApp((s) => s.prices);
  const batch = Math.max(1, Math.min(econ.maxRunsForMarket ?? 10, 100));
  const plan = researchPlan(d, econ, settings, skills, prices, researchIndex, batch);
  const weeklyRuns = econ.maxRunsForMarket != null ? (econ.maxRunsForMarket * 7) / Math.max(1, settings.sellThroughDays) : null;
  return (
    <div className="mt-3 border-t border-slate-800 pt-2 text-[11px]">
      <div className="flex flex-wrap gap-x-3 items-baseline mb-1">
        <span className="text-slate-300 font-semibold">Material research payback</span>
        <span className="text-slate-500">
          {econ.owned ? `your ${econ.owned.runs === -1 ? 'BPO' : 'BPC'} is ME${econ.owned.me}` : 'from a freshly bought BPO (ME0)'} · Metallurgy {lvl(skills, SKILL.METALLURGY)} ·
          research index {(researchIndex * 100).toFixed(2)}% · savings at {batch}-run batches
        </span>
      </div>
      {!plan.canResearch ? <div className="text-slate-500">{plan.reason}</div> : (
        <div className="overflow-x-auto">
          <table className="eve-table">
            <thead><tr><th>To</th><th className="num">Time (cumulative)</th><th className="num">Job fees (cumulative)</th><th className="num">Saves / run</th><th className="num">Pays back after</th></tr></thead>
            <tbody>
              {plan.steps.map((s) => (
                <tr key={s.toMe} className={s.toMe === 10 ? 'text-slate-200' : ''}>
                  <td>ME{s.toMe}</td>
                  <td className="num">{formatDuration(s.cumulativeSeconds)}</td>
                  <td className="num">{isk(s.cumulativeCost)}</td>
                  <td className="num">{isk(s.savingPerRun)}</td>
                  <td className="num">{s.paybackRuns == null ? 'never' : `${num(s.paybackRuns)} run${s.paybackRuns === 1 ? '' : 's'}${weeklyRuns ? ` (${s.paybackRuns / weeklyRuns < 1 ? '<1 wk' : `~${Math.ceil(s.paybackRuns / weeklyRuns)} wk`})` : ''}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-slate-500 mt-1">Your research slots are separate from manufacturing; time includes Metallurgy and your {settings.factory.kind} bonus. Weeks assume you sell what the market absorbs at {settings.marketSharePct}% share.</p>
        </div>
      )}
    </div>
  );
}

function SortTh({ label, k, sort, setSort }: { label: string; k: Sort; sort: Sort; setSort: (s: Sort) => void }) {
  return (
    <th className={`num cursor-pointer select-none ${sort === k ? 'text-sky-300' : ''}`} onClick={() => setSort(k)}>{label}{sort === k ? ' ▾' : ''}</th>
  );
}

/** Unowned blueprint: its price and how long building it takes to pay that back. */
function BuyBadge({ cost, weeks, target }: { cost: number | null; weeks: number | null; target: number }) {
  if (weeks == null) return <Badge tone="amber">buy {isk(cost)}</Badge>;
  const label = !isFinite(weeks) ? 'never pays back' : weeks < 1 ? 'pays back < 1 wk' : `pays back ${weeks.toFixed(weeks < 10 ? 1 : 0)} wk`;
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Badge tone="amber">buy {isk(cost)}</Badge>
      <span className={`text-[10px] ${weeks <= target ? 'text-emerald-400' : 'text-rose-400'}`} title={`At your market share and slot hours. Settings → Blueprint payback is ${target} wk.`}>{label}</span>
    </span>
  );
}
