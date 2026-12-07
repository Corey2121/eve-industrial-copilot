import { useState } from 'react';
import { typeName } from '../data/gameData';
import { newRule, WATCH_LABEL } from '../engine/watch';
import type { WatchKind } from '../engine/types';
import { useApp } from '../store/app';

/** Star toggle that adds/removes an item on the price watchlist. */
export function WatchStar({ typeId, kinds = ['sellAbove', 'buyBelow'], suggest }: {
  typeId: number;
  kinds?: WatchKind[];
  /** Pre-filled threshold for each kind. */
  suggest?: Partial<Record<WatchKind, number>>;
}) {
  const rules = useApp((s) => s.settings.watchlist);
  const setSettings = useApp((s) => s.setSettings);
  const loadHistory = useApp((s) => s.loadHistory);
  const mine = rules.filter((r) => r.typeId === typeId);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<WatchKind>(kinds[0]);
  const [value, setValue] = useState<string>(suggest?.[kinds[0]] != null ? String(Math.round(suggest[kinds[0]]!)) : '');

  const add = () => {
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) return;
    setSettings({ watchlist: [...rules, newRule(typeId, kind, v)] });
    void loadHistory([typeId]);
    setOpen(false);
  };

  return (
    <span className="relative inline-block" onClick={(e) => e.stopPropagation()}>
      <button
        className={`text-sm leading-none px-0.5 ${mine.length ? 'text-amber-300' : 'text-slate-600 hover:text-amber-200'}`}
        title={mine.length ? `${mine.length} alert(s) on ${typeName(typeId)} — click to manage` : `Watch ${typeName(typeId)}`}
        aria-label={`Watch ${typeName(typeId)}`}
        onClick={() => setOpen(!open)}
      >
        {mine.length ? '★' : '☆'}
      </button>
      {open && (
        <div className="absolute z-40 left-0 top-5 w-64 eve-panel rounded-lg p-2.5 text-[11px] space-y-2 shadow-xl text-left">
          <div className="font-semibold text-slate-200">{typeName(typeId)}</div>
          {mine.map((r) => (
            <div key={r.id} className="flex justify-between gap-2 text-slate-300">
              <span>{WATCH_LABEL[r.kind]} {r.value.toLocaleString()}</span>
              <button className="text-rose-300" onClick={() => setSettings({ watchlist: rules.filter((x) => x.id !== r.id) })}>remove</button>
            </div>
          ))}
          <select className="eve-input w-full" value={kind} onChange={(e) => {
            const k = e.target.value as WatchKind;
            setKind(k);
            if (suggest?.[k] != null) setValue(String(Math.round(suggest[k]!)));
          }}>
            {kinds.map((k) => <option key={k} value={k}>{WATCH_LABEL[k]}</option>)}
          </select>
          <div className="flex gap-2">
            <input className="eve-input flex-1" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'marginAbove' ? 'e.g. 25' : 'ISK'} />
            <button className="eve-btn-primary" onClick={add}>Add</button>
          </div>
          <button className="text-slate-500" onClick={() => setOpen(false)}>close</button>
        </div>
      )}
    </span>
  );
}
