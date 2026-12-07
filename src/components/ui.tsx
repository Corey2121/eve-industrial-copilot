import { useEffect, useState, type ReactNode } from 'react';
import { countdown } from '../lib/format';

export function Panel({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`eve-panel rounded-xl p-4 ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between gap-2 pb-2 mb-3 border-b border-sky-400/30">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-sky-400">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone = 'white' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'white' | 'emerald' | 'amber' | 'sky' | 'rose' }) {
  const color = { white: 'text-white', emerald: 'text-emerald-400', amber: 'text-amber-300', sky: 'text-sky-300', rose: 'text-rose-400' }[tone];
  return (
    <div className="bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2.5 min-w-0">
      <div className="text-[11px] text-slate-400 truncate">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 truncate">{sub}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'sky' | 'rose' }) {
  const c = {
    slate: 'bg-slate-800 text-slate-300',
    emerald: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    sky: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
  }[tone];
  return <span className={`inline-block text-[11px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap ${c}`}>{children}</span>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] text-slate-400 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-slate-500 mt-0.5">{hint}</span>}
    </label>
  );
}

export function Select<T extends string | number>({ value, onChange, options, className = '' }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; className?: string;
}) {
  return (
    <select
      className={`eve-input w-full ${className}`}
      value={String(value)}
      onChange={(e) => {
        const raw = e.target.value;
        const match = options.find(([v]) => String(v) === raw);
        if (match) onChange(match[0]);
      }}
    >
      {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
    </select>
  );
}

export function NumberInput({ value, onChange, step = 1, min, max, className = '' }: {
  value: number | null; onChange: (v: number | null) => void; step?: number; min?: number; max?: number; className?: string;
}) {
  return (
    <input
      type="number" className={`eve-input w-full ${className}`} step={step} min={min} max={max}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    />
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-sky-500" />
      {label}
    </label>
  );
}

/** Self-ticking countdown so the rest of the app doesn't re-render every second. */
export function Countdown({ to }: { to: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = to - now;
  return <span className={`tabular-nums ${ms <= 0 ? 'text-rose-400' : ms < 4 * 3600e3 ? 'text-amber-300' : 'text-emerald-300'}`}>{countdown(ms)}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-xs text-slate-500 py-6 text-center">{children}</div>;
}

export function TypeIcon({ id, size = 20 }: { id: number; size?: number }) {
  return (
    <img
      src={`https://images.evetech.net/types/${id}/icon?size=32`} width={size} height={size} alt="" loading="lazy"
      className="inline-block rounded-sm bg-slate-800 shrink-0"
      onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')}
    />
  );
}

/** Tiny inline price chart (oldest → newest). */
export function Sparkline({ values, width = 80, height = 20 }: { values?: number[]; width?: number; height?: number }) {
  if (!values || values.length < 2) return <span className="text-slate-600 text-[10px]">—</span>;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 1 - ((v - min) / span) * (height - 2)).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  return (
    <svg width={width} height={height} className="inline-block align-middle" aria-label={`30-day price trend, ${up ? 'up' : 'down'}`}>
      <polyline points={pts} fill="none" stroke={up ? '#34d399' : '#fb7185'} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
