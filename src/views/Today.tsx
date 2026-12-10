import { useEffect, useMemo } from 'react';
import { Badge, Countdown, Panel, Sparkline, Stat, TypeIcon } from '../components/ui';
import { ACTIVITY_LABEL } from '../engine/mining';
import { WATCH_LABEL } from '../engine/watch';
import { gameData, typeName } from '../data/gameData';
import { formatDuration, stepLabel } from '../engine/skills';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useInventoryReport, useLedgerSummary, usePlan, usePlanetReports, useRankedBuilds, useWatchStatus } from '../store/derived';

const TOP_FILTER = { mineralsOnly: true, ownedOnly: false, category: 'all', search: '' } as const;

export default function Today() {
  const setTab = useApp((s) => s.setTab);
  const session = useApp((s) => s.session);
  const queue = useApp((s) => s.character.queue);
  const jobs = useApp((s) => s.character.jobs);
  const loadHistory = useApp((s) => s.loadHistory);
  const plan = usePlan();
  const inv = useInventoryReport('all');
  const planets = usePlanetReports('buy');
  const builds = useRankedBuilds(TOP_FILTER);
  const d = gameData();
  const watch = useWatchStatus();
  const triggered = watch.filter((w) => w.triggered);
  const ledger = useLedgerSummary();
  const orderStatus = useApp((s) => s.orderStatus);
  const undercut = Object.values(orderStatus).filter((o) => o.undercut);
  const hoursSource = useApp((s) => s.settings.miningHoursSource);
  const watchIds = useMemo(() => watch.map((w) => w.rule.typeId), [watch]);
  useEffect(() => { if (watchIds.length) void loadHistory(watchIds); }, [watchIds, loadHistory]);

  // Make sure the top builds have liquidity data so the shortlist is realistic.
  const topIds = useMemo(() => builds.slice(0, 25).map((b) => b.bp.product), [builds]);
  useEffect(() => { void loadHistory(topIds); }, [topIds, loadHistory]);
  const liquidTop = builds.filter((b) => b.canBuild && b.profit > 0 && (b.dailyVolume ?? 0) * 0.1 >= b.bp.qty).slice(0, 5);

  const extractors = planets.flatMap((p) => p.extractors).sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));
  const attention = extractors.filter((e) => e.state !== 'running');
  const underfed = planets.flatMap((p) => p.underfed.map((u) => ({ planet: p.planet.name, ...u })));
  const jobsDone = jobs.filter((j) => j.status === 'active' && Date.parse(j.endDate) < Date.now());

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Projected ISK / week" value={isk(plan.now.total)} sub="mining + manufacturing + PI, net of fees" tone="emerald" />
        <Stat label={`Mining · ${plan.now.bestOre ? ACTIVITY_LABEL[plan.now.bestOre.activity] : '—'}`} value={isk(plan.now.mining)}
          sub={plan.now.bestOre ? `${plan.now.fit?.hull.name ?? '—'} · ${plan.now.bestOre.name} (${plan.now.bestOre.how}) · ${hoursSource === 'ledger' && ledger?.hoursPerWeek ? `${ledger.hoursPerWeek.toFixed(1)} h/wk from ledger` : 'manual hours'}` : 'no prices yet'} tone="sky" />
        <Stat label="Manufacturing" value={isk(plan.now.manufacturing)} sub="top builds × your slots" tone="amber" />
        <Stat label="Planetary industry" value={isk(plan.now.pi)} sub={`${planets.length} colonies`} />
      </div>

      {!session && (
        <div className="eve-panel rounded-xl p-3 text-xs text-slate-300 flex flex-wrap items-center gap-3 justify-between">
          <span>You're viewing demo data. Log in to use your real skills, hangar, blueprints and colonies. Everything updates automatically after that.</span>
          <button className="eve-btn-primary" onClick={() => setTab('settings')}>Set up login</button>
        </div>
      )}

      {triggered.length > 0 && (
        <Panel title={`Watchlist — ${triggered.length} alert${triggered.length > 1 ? 's' : ''} triggered`} right={<button className="eve-btn" onClick={() => setTab('settings')}>Manage →</button>}>
          <ul className="space-y-1.5 text-xs">
            {triggered.map((w) => (
              <li key={w.rule.id} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2"><TypeIcon id={w.rule.typeId} size={16} /><span className="text-white">{typeName(w.rule.typeId)}</span>
                  <span className="text-slate-400">{WATCH_LABEL[w.rule.kind].toLowerCase()} {w.rule.kind === 'marginAbove' ? `${w.rule.value}%` : isk(w.rule.value)}</span></span>
                <span className="flex items-center gap-2"><Sparkline values={w.series} width={64} height={16} />
                  <span className="text-emerald-400 font-semibold">{w.rule.kind === 'marginAbove' ? `${w.current!.toFixed(0)}%` : isk(w.current)}</span></span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {undercut.length > 0 && (
        <div className="eve-panel rounded-xl p-3 text-xs text-rose-200 flex flex-wrap gap-3 justify-between items-center">
          <span>{undercut.length} market order{undercut.length > 1 ? 's' : ''} undercut or outbid: {undercut.slice(0, 3).map((o) => typeName(o.order.typeId)).join(', ')}{undercut.length > 3 ? '…' : ''}</span>
          <button className="eve-btn" onClick={() => setTab('market')}>Market →</button>
        </div>
      )}

      {ledger?.suggestion && (
        <div className="eve-panel rounded-xl p-3 text-xs text-emerald-200 flex flex-wrap gap-3 justify-between items-center">
          <span>From your mining ledger: switching from {ledger.suggestion.from} to <b>{ledger.suggestion.to.ore.name}</b> ({ledger.suggestion.to.zone.where}) would earn about <b>{isk(ledger.suggestion.weeklyGain)}</b> more per week.</span>
          <button className="eve-btn" onClick={() => setTab('mining')}>Mining →</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Your ore — best move right now" right={<button className="eve-btn" onClick={() => setTab('inventory')}>Details →</button>}>
          <p className="text-sm text-white mb-3">{inv.recommendation}</p>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Sell ore" value={isk(inv.totals.sellOreInstant)} />
            <Stat label="Reprocess & sell" value={isk(inv.totals.reprocessInstant)} />
            <Stat label="Reprocess & build" value={isk(inv.totals.buildPlan)} tone={inv.totals.buildPlan > inv.totals.bestPerStack ? 'emerald' : 'white'} />
          </div>
          {inv.ore[0]?.breakEvenYield != null && (
            <p className="text-[11px] text-slate-400 mt-2">
              Your refining yield is {(inv.ore[0].yield * 100).toFixed(1)}%. Reprocessing {inv.ore[0].ore.name} only beats selling it at ≥{(inv.ore[0].breakEvenYield * 100).toFixed(1)}% yield.
            </p>
          )}
        </Panel>

        <Panel title="Next skills to train" right={<button className="eve-btn" onClick={() => setTab('skills')}>Full plan →</button>}>
          {queue.length > 0 && (
            <p className="text-[11px] text-slate-400 mb-2">
              Training now: <span className="text-sky-300">{stepLabel(d, [queue[0].skillId, queue[0].level])}</span>
              {queue[0].finish && <> — done in <Countdown to={Date.parse(queue[0].finish)} /></>}
              {queue.length > 1 && <> · {queue.length - 1} more queued</>}
            </p>
          )}
          <ol className="space-y-2">
            {plan.steps.slice(0, 4).map((s, i) => (
              <li key={s.id} className="flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="text-slate-500 mr-1">{i + 1}.</span>
                  <span className="text-white font-medium">{s.title}</span>
                  {s.inQueue && <Badge tone="sky">queued</Badge>}
                  <div className="text-[11px] text-slate-500 truncate">{s.steps.map((x) => stepLabel(d, x)).join(' → ')}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-emerald-400 font-semibold">+{isk(s.weeklyGain)}/wk</div>
                  <div className="text-[11px] text-slate-500">{formatDuration(s.trainSeconds)}</div>
                </div>
              </li>
            ))}
            {plan.steps.length === 0 && <li className="text-xs text-slate-500">No ISK-improving skills found with current prices — check back after prices load.</li>}
          </ol>
        </Panel>

        <Panel title="Planetary industry" right={<button className="eve-btn" onClick={() => setTab('planets')}>Colonies →</button>}>
          {extractors.length === 0 && <p className="text-xs text-slate-500">No colonies synced.</p>}
          {attention.length === 0 && extractors.length > 0 && <p className="text-xs text-emerald-300 mb-2">All extractors running.</p>}
          <ul className="space-y-1.5">
            {extractors.slice(0, 6).map((e, i) => (
              <li key={i} className="flex items-center justify-between text-xs gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <TypeIcon id={e.productTypeId} size={16} />
                  <span className="truncate">{e.planet.name} · {typeName(e.productTypeId)}</span>
                </span>
                {e.expiresAt ? <Countdown to={e.expiresAt} /> : <Badge tone="rose">idle</Badge>}
              </li>
            ))}
          </ul>
          {underfed.length > 0 && (
            <p className="text-[11px] text-amber-300 mt-2">
              Under-supplied factories: {underfed.map((u) => `${u.planet} (${typeName(u.typeId)} ${Math.round((u.supply / u.demand) * 100)}%)`).join(', ')}
            </p>
          )}
        </Panel>

        <Panel title="Best builds from minerals" right={<button className="eve-btn" onClick={() => setTab('industry')}>All builds →</button>}>
          {jobsDone.length > 0 && <p className="text-xs text-emerald-300 mb-2">{jobsDone.length} industry job(s) ready to deliver.</p>}
          <table className="eve-table">
            <thead><tr><th>Item</th><th className="num">ISK/hr/slot</th><th className="num">Margin</th><th className="num">Sold/day</th></tr></thead>
            <tbody>
              {liquidTop.map((b) => (
                <tr key={b.bp.bp}>
                  <td><span className="flex items-center gap-2"><TypeIcon id={b.bp.product} size={16} />{b.name}</span></td>
                  <td className="num text-emerald-400">{isk(b.iskPerHour)}</td>
                  <td className="num">{b.marginPct.toFixed(0)}%</td>
                  <td className="num">{num(b.dailyVolume)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {liquidTop.length === 0 && <p className="text-xs text-slate-500">Loading market history…</p>}
        </Panel>
      </div>
    </div>
  );
}
