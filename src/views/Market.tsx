import { useState } from 'react';
import { Badge, Empty, Panel, Stat, TypeIcon } from '../components/ui';
import { typeName } from '../data/gameData';
import type { OrderStatus } from '../engine/orders';
import type { ItemKind } from '../engine/wallet';
import { ago, isk, num } from '../lib/format';
import { useApp } from '../store/app';
import { useWalletReport } from '../store/derived';

const KIND_LABEL: Record<ItemKind, string> = { ore: 'Ore', mineral: 'Mineral', product: 'Build', pi: 'PI', other: 'Other' };

export default function Market() {
  return (
    <div className="space-y-4">
      <OrdersPanel />
      <RealizedPanel />
    </div>
  );
}

function OrdersPanel() {
  const orders = useApp((s) => s.character.orders ?? []);
  const status = useApp((s) => s.orderStatus);
  const checking = useApp((s) => s.syncing.orders);
  const check = useApp((s) => s.checkOrders);
  const isDemo = useApp((s) => s.character.isDemo);
  const notify = useApp((s) => s.notify);
  const rows = orders.map((o) => ({ o, st: status[o.orderId] as OrderStatus | undefined }))
    .sort((a, b) => Number(b.st?.undercut ?? 0) - Number(a.st?.undercut ?? 0) || b.o.price * b.o.volumeRemain - a.o.price * a.o.volumeRemain);
  const undercut = rows.filter((r) => r.st?.undercut).length;
  const checkedAt = Math.min(...rows.map((r) => r.st?.checkedAt ?? Infinity));
  const sellValue = orders.filter((o) => !o.isBuy).reduce((s, o) => s + o.price * o.volumeRemain, 0);
  const escrow = orders.filter((o) => o.isBuy).reduce((s, o) => s + o.price * o.volumeRemain, 0);

  const copy = async (v: number) => {
    try { await navigator.clipboard.writeText(v.toFixed(2)); notify(`Copied ${v.toLocaleString()} — paste it into Modify Order`); } catch { /* ignore */ }
  };

  return (
    <Panel title={`Your market orders${isDemo ? ' (demo — priced against the live Jita 4-4 book)' : ''}`}
      right={<button className="eve-btn" disabled={checking || !orders.length} onClick={() => void check()}>{checking ? 'Checking…' : '↻ Check competition'}</button>}>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Stat label="Active orders" value={num(orders.length)} sub={`${orders.filter((o) => !o.isBuy).length} sell · ${orders.filter((o) => o.isBuy).length} buy`} />
        <Stat label="Undercut / outbid" value={num(undercut)} tone={undercut ? 'rose' : 'emerald'} sub={Number.isFinite(checkedAt) ? `checked ${ago(checkedAt)}` : 'not checked yet'} />
        <Stat label="Listed for sale" value={isk(sellValue)} sub="price × remaining" tone="sky" />
        <Stat label="Buy order escrow" value={isk(escrow)} />
      </div>
      {orders.length === 0 ? <Empty>No active orders. Listing ore or builds as sell orders usually beats selling instantly — the Ore & Inventory tab shows by how much.</Empty> : (
        <div className="overflow-x-auto">
          <table className="eve-table">
            <thead><tr><th>Item</th><th>Side</th><th className="num">Your price</th><th className="num">Best other</th><th className="num">Position</th><th className="num">Remaining</th><th className="num">Expires</th><th>Suggested</th></tr></thead>
            <tbody>
              {rows.map(({ o, st }) => (
                <tr key={o.orderId} className={st?.undercut ? 'bg-rose-500/5' : ''}>
                  <td><span className="flex items-center gap-2"><TypeIcon id={o.typeId} size={16} />{typeName(o.typeId)}</span></td>
                  <td>{o.isBuy ? <Badge tone="sky">buy</Badge> : <Badge>sell</Badge>}</td>
                  <td className="num">{o.price ? num(o.price, 2) : '…'}</td>
                  <td className={`num ${st?.undercut ? 'text-rose-400 font-semibold' : 'text-slate-400'}`}>{st?.competitor != null ? num(st.competitor, 2) : st ? 'none' : '…'}</td>
                  <td className="num">{st ? (st.undercut ? <Badge tone="rose">#{st.rank} — {o.isBuy ? 'outbid' : 'undercut'}</Badge> : <Badge tone="emerald">#1</Badge>) : '—'}</td>
                  <td className="num">{num(o.volumeRemain)} / {num(o.volumeTotal)}</td>
                  <td className="num">{st ? `${st.daysLeft.toFixed(1)} d` : '—'}</td>
                  <td>{st?.suggested != null ? <button className="eve-btn" title="Copy price" onClick={() => void copy(st.suggested!)}>{num(st.suggested, 2)} ⧉</button> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-500 mt-2">
            Compared with other orders at the same station (ESI order books refresh every 5 minutes; checked on every character sync).
            Suggested prices are one valid price step better (EVE allows 4 significant digits). Undercuts also trigger alerts — see Settings.
          </p>
        </div>
      )}
    </Panel>
  );
}

function RealizedPanel() {
  const report = useWalletReport();
  const session = useApp((s) => s.session);
  const synced = useApp((s) => s.character.lastSync.wallet);
  const [kind, setKind] = useState<ItemKind | 'all'>('all');
  if (!report) return <Panel title="What you actually earned"><Empty>{session ? 'Wallet not synced yet.' : 'Log in to see your wallet.'}</Empty></Panel>;
  const t = report.totals;
  const items = report.items.filter((i) => i.soldQty > 0 && (kind === 'all' || i.kind === kind));
  const kinds = [...new Set(report.items.map((i) => i.kind))];
  return (
    <Panel title={`What you actually earned — last ${report.days} days`} right={<span className="text-[11px] text-slate-500">{synced ? `wallet synced ${ago(synced)}` : 'demo wallet'}</span>}>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-3">
        <Stat label="Wallet balance" value={isk(report.balance)} />
        <Stat label="Sold" value={isk(t.sold)} tone="emerald" sub="gross" />
        <Stat label="Bought" value={isk(t.bought)} />
        <Stat label="Sales tax + broker fees" value={isk(t.salesTax + t.brokerFees)} tone="rose" sub={t.sold ? `${(((t.salesTax + t.brokerFees) / t.sold) * 100).toFixed(1)}% of sales` : undefined} />
        <Stat label="Industry + PI fees" value={isk(t.industryFees + t.piTaxes)} tone="amber" />
      </div>

      {report.insights.length > 0 && (
        <ul className="text-xs rounded-lg border border-sky-500/30 bg-sky-500/5 text-sky-100 px-3 py-2 mb-3 space-y-1 list-disc list-inside">
          {report.insights.map((s) => <li key={s}>{s}</li>)}
        </ul>
      )}

      <div className="flex gap-1 mb-2 text-[11px]">
        {(['all', ...kinds] as (ItemKind | 'all')[]).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`px-2 py-0.5 rounded border ${kind === k ? 'border-sky-400 text-sky-200 bg-sky-500/10' : 'border-slate-700 text-slate-400'}`}>{k === 'all' ? 'All' : KIND_LABEL[k]}</button>
        ))}
      </div>
      {items.length === 0 ? <Empty>No sales in this window.</Empty> : (
        <div className="overflow-x-auto">
          <table className="eve-table">
            <thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Net after fees</th><th className="num">Avg net / unit</th><th className="num">Instant sale today</th><th className="num">Reprocessed today</th><th className="num">Build cost today</th><th className="num">Realized profit</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.typeId}>
                  <td><span className="flex items-center gap-2"><TypeIcon id={i.typeId} size={16} />{i.name}<span className="text-[10px] text-slate-500">{KIND_LABEL[i.kind]}</span></span></td>
                  <td className="num">{num(i.soldQty)}</td>
                  <td className="num text-emerald-400">{isk(i.net)}</td>
                  <td className="num">{num(i.avgNetPrice, i.avgNetPrice < 100 ? 2 : 0)}</td>
                  <td className={`num ${i.instantToday > i.net ? 'text-amber-300' : 'text-slate-400'}`}>{i.instantToday ? isk(i.instantToday) : '—'}</td>
                  <td className={`num ${i.reprocessToday != null && i.reprocessToday > i.net ? 'text-amber-300' : 'text-slate-400'}`}>{i.reprocessToday != null ? isk(i.reprocessToday) : '—'}</td>
                  <td className="num text-slate-400">{i.buildCost != null ? isk(i.buildCost) : '—'}</td>
                  <td className={`num ${i.profit == null ? '' : i.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {i.profit != null ? `${isk(i.profit)} (${i.marginPct!.toFixed(0)}%)` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-500 mt-2">
            Sales tax is matched to each sale from your journal; broker fees are shared out by sales value. "Today" columns re-value what you sold at
            current prices so you can see whether listing, reprocessing or building was the right call. Build cost uses today's mineral prices,
            so realized profit is an estimate.
          </p>
        </div>
      )}

      {report.flows.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="text-sky-300 cursor-pointer">Cash flow by type ({report.days} days)</summary>
          <table className="eve-table mt-2 max-w-md">
            <tbody>{report.flows.map((f) => <tr key={f.label}><td>{f.label}</td><td className={`num ${f.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{isk(f.amount)}</td></tr>)}</tbody>
          </table>
        </details>
      )}
    </Panel>
  );
}
