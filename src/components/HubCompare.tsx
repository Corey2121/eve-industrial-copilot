import { useMemo } from 'react';
import { gameData } from '../data/gameData';
import { compareHubs } from '../engine/hubs';
import { isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useFees } from '../store/derived';
import { Badge, Field, NumberInput, Toggle } from './ui';

/** Net proceeds of selling `items` at each trade hub after hauling them there from `fromSystemId`. */
export function HubCompare({ items, fromSystemId, label }: { items: { typeId: number; qty: number }[]; fromSystemId: number | null; label: string }) {
  const d = gameData();
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const hubQuotes = useApp((s) => s.hubQuotes);
  const loading = useApp((s) => s.syncing.hubs);
  const load = useApp((s) => s.loadHubQuotes);
  const f = useFees();
  const ids = items.map((i) => i.typeId);
  const loaded = Object.keys(hubQuotes).length > 0;
  const rows = useMemo(() => (loaded ? compareHubs(d, items, hubQuotes, fromSystemId, settings, f) : []), [d, items, hubQuotes, fromSystemId, settings, f, loaded]);
  const m3 = items.reduce((s, i) => s + i.qty * (d.types.get(i.typeId)?.vol ?? 0), 0);
  const here = rows.find((r) => r.hub === settings.hub);
  const fromIdx = fromSystemId != null ? d.map.indexById.get(fromSystemId) : undefined;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-end gap-3">
        <button className="eve-btn-primary" disabled={loading || !items.length} onClick={() => void load(ids)}>
          {loading ? 'Loading hub prices…' : rows.length ? '↻ Refresh hub prices' : `Compare hubs for ${label}`}
        </button>
        <Field label="Hauling cost (ISK per m³ per jump)">
          <NumberInput value={settings.haulIskPerM3Jump} min={0} step={1} onChange={(v) => setSettings({ haulIskPerM3Jump: v ?? 0 })} className="w-28" />
        </Field>
        <Toggle checked={settings.haulAvoidLowsec} onChange={(v) => setSettings({ haulAvoidLowsec: v })} label="High-sec routes only" />
        <span className="text-slate-500 ml-auto">{num(m3)} m³ from {fromIdx != null ? d.map.names[fromIdx] : 'unknown location (no haul cost)'}</span>
      </div>
      {rows.length > 0 && (
        <table className="eve-table">
          <thead><tr><th>Hub</th><th className="num">Jumps</th><th className="num">Sell instantly</th><th className="num">Haul cost</th><th className="num">Net</th><th className="num">vs {settings.hub}</th><th className="num">Net if listed</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.hub} className={r.hub === settings.hub ? 'bg-sky-500/5' : ''}>
                <td className="text-white">{r.name} {i === 0 && <Badge tone="emerald">best</Badge>} {r.missing > 0 && <Badge tone="amber">{r.missing} item(s) unpriced</Badge>}</td>
                <td className="num">{r.jumps ?? '—'}{r.jumps != null && !r.highsecOnly && settings.haulAvoidLowsec && <span className="text-amber-300" title="No high-sec-only route"> ⚠</span>}</td>
                <td className="num">{isk(r.instant)}</td>
                <td className="num text-slate-400">{r.haulCost ? `−${isk(r.haulCost)}` : '—'}</td>
                <td className="num text-emerald-400 font-semibold">{isk(r.netInstant)}</td>
                <td className={`num ${here && r.netInstant - here.netInstant > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>{here ? `${r.netInstant - here.netInstant >= 0 ? '+' : ''}${isk(r.netInstant - here.netInstant)}` : '—'}</td>
                <td className="num">{isk(r.netList)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 0 && <p className="text-[11px] text-slate-500">Haul cost = volume × rate × jumps (a courier contract or your own hauler's time). Prices are each hub's best-5% order percentile, after your sales tax{settings.sellMode === 'list' ? ' and broker fee' : ''}.</p>}
    </div>
  );
}
