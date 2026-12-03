import { useState } from 'react';
import { Badge, Countdown, Panel, Stat } from '../components/ui';
import { gameData } from '../data/gameData';
import { SKILL, formatDuration, lvl, stepLabel } from '../engine/skills';
import { isk } from '../lib/format';
import { useApp } from '../store/app';
import { usePlan } from '../store/derived';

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
