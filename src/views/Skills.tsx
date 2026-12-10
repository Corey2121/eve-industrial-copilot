import { useState } from 'react';
import { Badge, Countdown, Panel, Stat } from '../components/ui';
import { gameData } from '../data/gameData';
import { SKILL, formatDuration, lvl, stepLabel } from '../engine/skills';
import { isk } from '../lib/format';
import { useApp } from '../store/app';
import { useAttributeAdvice, usePlan } from '../store/derived';
import { ATTRS, ATTR_SLOT, combinePlan, exportPlan } from '../engine/skillplan';

const EDITABLE = [
  SKILL.MINING, SKILL.ASTROGEOLOGY, SKILL.MINING_UPGRADES, SKILL.MINING_FRIGATE, SKILL.MINING_DESTROYER, SKILL.MINING_BARGE,
  SKILL.EXHUMERS, SKILL.REPROCESSING, SKILL.REPROCESSING_EFFICIENCY, 60377, 60378, 60379, 60380, SKILL.INDUSTRY,
  SKILL.ADVANCED_INDUSTRY, SKILL.MASS_PRODUCTION, SKILL.ADVANCED_MASS_PRODUCTION, SKILL.SCIENCE, SKILL.ACCOUNTING,
  SKILL.BROKER_RELATIONS, SKILL.COMMAND_CENTER_UPGRADES, SKILL.INTERPLANETARY_CONSOLIDATION, 3327, 3443,
];

export default function SkillsView() {
  const plan = usePlan();
  const ch = useApp((s) => s.character);
  const session = useApp((s) => s.session);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const [showAll, setShowAll] = useState(false);
  const d = gameData();
  const steps = showAll ? plan.steps : plan.steps.slice(0, 10);

  const setLevel = (id: number, level: number) => {
    useApp.setState({ character: { ...ch, skills: { ...ch.skills, [id]: { level, sp: 0 } } } });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Projected ISK / week now" value={isk(plan.now.total)} tone="emerald" />
          <Stat label="Mining" value={isk(plan.now.mining)} sub={`${settings.miningHoursPerWeek}h/week`} />
          <Stat label="Manufacturing" value={isk(plan.now.manufacturing)} sub={`${settings.mfgSlotHoursPerWeek}h/slot/week`} />
          <Stat label="Planetary industry" value={isk(plan.now.pi)} />
        </div>

        <Panel
          title="Recommended next steps — ranked by ISK gained per day of training"
          right={<span className="text-[11px] text-slate-500">Recalculated on every skill sync</span>}
        >
          <p className="text-[11px] text-slate-400 mb-3">
            Each step is valued by re-running your mining, refining, manufacturing and PI numbers with the extra skills, so
            it accounts for current prices, your fees and what you can fly. Train one and the list re-ranks automatically.
          </p>
          <div className="space-y-2">
            {steps.map((s, i) => (
              <div key={s.id} className="bg-slate-900/70 border border-slate-800 rounded-lg p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-slate-500 text-xs">{i + 1}.</span>
                      <span className="text-sm font-semibold text-white">{s.title}</span>
                      {s.note && <span className="text-[11px] text-slate-400">{s.note}</span>}
                      <Badge tone={s.kind === 'unlock' ? 'amber' : 'slate'}>{s.kind === 'unlock' ? 'unlock' : 'level'}</Badge>
                      {s.inQueue && <Badge tone="sky">in your queue</Badge>}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {s.steps.map((x) => stepLabel(d, x)).join(' → ')}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-emerald-400 font-bold text-sm">+{isk(s.weeklyGain)} / week</div>
                    <div className="text-[11px] text-slate-400">train {formatDuration(s.trainSeconds)} · pays {isk(s.gainPerDay)}/wk per training day</div>
                  </div>
                </div>
                <div className="flex gap-3 text-[11px] text-slate-500 mt-1.5">
                  {s.breakdown.mining !== 0 && <span>mining {s.breakdown.mining > 0 ? '+' : ''}{isk(s.breakdown.mining)}</span>}
                  {s.breakdown.manufacturing !== 0 && <span>manufacturing {s.breakdown.manufacturing > 0 ? '+' : ''}{isk(s.breakdown.manufacturing)}</span>}
                  {s.breakdown.pi !== 0 && <span>PI {s.breakdown.pi > 0 ? '+' : ''}{isk(s.breakdown.pi)}</span>}
                </div>
              </div>
            ))}
            {plan.steps.length === 0 && <p className="text-xs text-slate-500">Waiting for prices…</p>}
          </div>
          {plan.steps.length > 10 && (
            <button className="eve-btn mt-3" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show top 10' : `Show all ${plan.steps.length}`}</button>
          )}
        </Panel>

        <ExportAndAttributes />
      </div>

      <div className="space-y-4">
        <Panel title="Skill queue">
          {ch.queue.length === 0 ? <p className="text-xs text-slate-500">{session ? 'Queue is empty.' : 'Log in to see your queue.'}</p> : (
            <ul className="space-y-1 text-xs">
              {ch.queue.slice(0, 12).map((q, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span>{stepLabel(d, [q.skillId, q.level])}</span>
                  {q.finish && <Countdown to={Date.parse(q.finish)} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Unlocked">
          <div className="text-[11px] text-slate-400 mb-1">Ships you can fly</div>
          <div className="flex flex-wrap gap-1 mb-3">{plan.unlocked.hulls.map((h) => <Badge key={h} tone="emerald">{h}</Badge>)}</div>
          <div className="text-[11px] text-slate-400 mb-1">Mining modules you can use</div>
          <div className="flex flex-wrap gap-1">{plan.unlocked.miners.map((h) => <Badge key={h}>{h}</Badge>)}</div>
        </Panel>

        <Panel title="Planner assumptions">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label>Mining hours / week<input className="eve-input w-full mt-1" type="number" value={settings.miningHoursPerWeek} onChange={(e) => setSettings({ miningHoursPerWeek: Number(e.target.value) })} /></label>
            <label>Job hours / slot / week<input className="eve-input w-full mt-1" type="number" value={settings.mfgSlotHoursPerWeek} onChange={(e) => setSettings({ mfgSlotHoursPerWeek: Number(e.target.value) })} /></label>
          </div>
          <label className="inline-flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={settings.alphaClone} onChange={(e) => setSettings({ alphaClone: e.target.checked })} /> Alpha clone (half training speed)</label>
        </Panel>

        <Panel title={session ? 'Your skills (from ESI)' : 'Demo skills — click to edit'}>
          <div className="space-y-1">
            {EDITABLE.filter((id) => d.skills.has(id)).map((id) => (
              <div key={id} className="flex items-center justify-between text-[11px] gap-2">
                <span className="text-slate-300 truncate">{d.skills.get(id)!.name}</span>
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map((l) => (
                    <button
                      key={l} disabled={Boolean(session)}
                      onClick={() => setLevel(id, lvl(ch.skills, id) === l ? l - 1 : l)}
                      className={`w-4 h-4 rounded text-[9px] font-bold ${lvl(ch.skills, id) >= l ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-500'}`}
                    >{l}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

const PLAN_SIZES: [number, string][] = [[3, 'Top 3'], [5, 'Top 5'], [10, 'Top 10'], [999, 'Everything']];
const ATTR_LABEL: Record<string, string> = { perception: 'Perception', memory: 'Memory', willpower: 'Willpower', intelligence: 'Intelligence', charisma: 'Charisma' };

function ExportAndAttributes() {
  const d = gameData();
  const plan = usePlan();
  const ch = useApp((s) => s.character);
  const notify = useApp((s) => s.notify);
  const [topN, setTopN] = useState(5);
  const [roman, setRoman] = useState(false);
  const advice = useAttributeAdvice(topN);
  const steps = combinePlan(plan.steps.slice(0, topN).map((s) => s.steps));
  const text = exportPlan(d, steps, roman);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); notify(`Copied ${steps.length} skill levels — paste into EVE's skill queue or Skill Plans → Import`); }
    catch { notify('Clipboard blocked — select the text and copy it manually', 'warn'); }
  };
  const remapAt = ch.remap?.availableAt ? Date.parse(ch.remap.availableAt) : null;
  const remapNow = !remapAt || remapAt <= Date.now();
  const days = (s: number) => `${(s / 86400).toFixed(1)} days`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Panel title="Export the plan to EVE" right={
        <select className="eve-input !w-32" value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
          {PLAN_SIZES.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
        </select>
      }>
        <p className="text-[11px] text-slate-400 mb-2">
          {steps.length} skill levels, prerequisites first · {formatDuration(advice.currentSeconds)} at your current attributes.
          In EVE: open the skill queue and press Ctrl+V, or Character → Skill Plans → Import from clipboard.
        </p>
        <textarea readOnly className="eve-input w-full h-40 font-mono text-[11px]" value={text} onFocus={(e) => e.currentTarget.select()} />
        <div className="flex items-center gap-3 mt-2">
          <button className="eve-btn-primary" disabled={!steps.length} onClick={() => void copy()}>Copy to clipboard</button>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400"><input type="checkbox" checked={roman} onChange={(e) => setRoman(e.target.checked)} /> Roman numerals (IV instead of 4)</label>
        </div>
      </Panel>

      <Panel title="Attributes for this plan">
        <div className="text-[11px] text-slate-400 mb-2">
          Plan leans on {advice.weights.slice(0, 2).map((w) => `${ATTR_LABEL[w.attr]} (${Math.round(w.share * 100)}%)`).join(' and ') || '—'}.
        </div>
        <table className="eve-table mb-3">
          <thead><tr><th>Attribute</th><th className="num">Base</th><th className="num">With implants</th>{advice.remap && <th className="num">Best remap</th>}</tr></thead>
          <tbody>
            {ATTRS.map((a) => (
              <tr key={a}>
                <td>{ATTR_LABEL[a]}</td>
                <td className="num">{advice.base[a]}</td>
                <td className="num">{advice.effective[a]}</td>
                {advice.remap && <td className={`num ${advice.remap.base[a] > advice.base[a] ? 'text-emerald-400' : advice.remap.base[a] < advice.base[a] ? 'text-slate-500' : ''}`}>{advice.remap.base[a]}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {advice.remap ? (
          <p className="text-xs text-emerald-200 mb-2">
            Remapping saves <b>{days(advice.remap.saved)}</b> ({formatDuration(advice.currentSeconds)} → {formatDuration(advice.remap.seconds)}).{' '}
            {ch.isDemo ? '' : remapNow ? <span className="text-emerald-300">You have a remap available now.</span>
              : <span className="text-slate-400">Next yearly remap {new Date(remapAt!).toLocaleDateString()}{ch.remap?.bonusRemaps ? `, or use one of your ${ch.remap.bonusRemaps} bonus remaps` : ''}.</span>}
            {' '}<span className="text-slate-400">A remap locks for a year — worth it when your next months of training lean the same way.</span>
          </p>
        ) : <p className="text-xs text-slate-400 mb-2">Your attributes already suit this plan — a remap would save under an hour.</p>}
        {advice.implants.length > 0 && (
          <>
            <div className="text-[11px] text-slate-400 mb-1">Training implants worth plugging in{advice.remap ? ' (after the remap)' : ''}:</div>
            <ul className="text-xs space-y-1">
              {advice.implants.slice(0, 3).map((i) => (
                <li key={i.attr} className="flex justify-between gap-2">
                  <span>Slot {ATTR_SLOT[i.attr]}: <span className="text-white">{i.name}</span> <span className="text-slate-500">+{i.bonus} {ATTR_LABEL[i.attr]}</span></span>
                  <span className="text-right"><span className="text-emerald-400">−{days(i.saved)}</span> <span className="text-slate-400">· {i.price != null ? isk(i.price) : 'no price'}</span></span>
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-slate-500 mt-1">Picked by ISK per day of training saved. Implants are lost if your pod dies — use a jump clone if you fly risky.</p>
          </>
        )}
      </Panel>
    </div>
  );
}
