// Things worth interrupting you for. Each alert has a stable key so it's delivered once.

import type { GameData } from '../data/gameData';
import type { OrderStatus } from './orders';
import type { WatchStatus } from './watch';
import type { CharacterData, Settings } from './types';

export type AlertKind = 'extractors' | 'skills' | 'jobs' | 'watchlist' | 'orders';

export interface Alert {
  key: string;
  kind: AlertKind;
  title: string;
  body: string;
  tab: 'planets' | 'skills' | 'industry' | 'today' | 'market';
}

const SOON_MS = 2 * 3600e3;

export function collectAlerts(
  data: GameData, ch: Pick<CharacterData, 'planets' | 'queue' | 'jobs'>, watch: WatchStatus[], settings: Settings, now = Date.now(),
  orders: OrderStatus[] = [],
): Alert[] {
  const on = settings.notifications;
  const out: Alert[] = [];
  const name = (id: number) => data.types.get(id)?.name ?? `#${id}`;

  if (on.extractors) {
    for (const p of ch.planets) {
      for (const pin of p.pins) {
        const exp = pin.extractor?.expiryTime ? Date.parse(pin.extractor.expiryTime) : NaN;
        if (!Number.isFinite(exp)) continue;
        const what = `${name(pin.extractor!.productTypeId)} extractor on ${p.name}`;
        if (exp <= now) out.push({ key: `ext-done:${p.planetId}:${pin.pinId}:${exp}`, kind: 'extractors', title: 'Extractor stopped', body: `${what} has finished — restart it.`, tab: 'planets' });
        else if (exp - now <= SOON_MS) out.push({ key: `ext-soon:${p.planetId}:${pin.pinId}:${exp}`, kind: 'extractors', title: 'Extractor ending soon', body: `${what} stops in ${Math.round((exp - now) / 60000)} min.`, tab: 'planets' });
      }
    }
  }
  if (on.skills) {
    for (const q of ch.queue) {
      if (q.finish && Date.parse(q.finish) <= now) {
        const roman = ['', 'I', 'II', 'III', 'IV', 'V'][q.level];
        out.push({ key: `skill:${q.skillId}:${q.level}`, kind: 'skills', title: 'Skill trained', body: `${data.skills.get(q.skillId)?.name ?? 'Skill'} ${roman} is done — your plan has been re-ranked.`, tab: 'skills' });
      }
    }
  }
  if (on.jobs) {
    for (const j of ch.jobs) {
      if (j.status === 'active' && Date.parse(j.endDate) <= now) {
        out.push({ key: `job:${j.jobId}`, kind: 'jobs', title: 'Industry job ready', body: `${j.runs}× ${name(j.productTypeId ?? j.blueprintTypeId)} is ready to deliver.`, tab: 'industry' });
      }
    }
  }
  if (on.watchlist) {
    for (const w of watch) {
      if (!w.triggered || w.current == null) continue;
      const v = w.rule.kind === 'marginAbove' ? `${w.current.toFixed(0)}%` : `${Math.round(w.current).toLocaleString()} ISK`;
      out.push({ key: `watch:${w.rule.id}`, kind: 'watchlist', title: `Watchlist: ${name(w.rule.typeId)}`, body: `${w.condition} ${w.rule.kind === 'marginAbove' ? `${w.rule.value}%` : w.rule.value.toLocaleString()} — now ${v}.`, tab: 'today' });
    }
  }
  if (on.orders) {
    for (const o of orders) {
      if (!o.undercut || o.competitor == null) continue;
      // keyed on the competing price, so each new undercut notifies once
      out.push({
        key: `order:${o.order.orderId}:${o.competitor}`, kind: 'orders',
        title: o.order.isBuy ? 'Buy order outbid' : 'Sell order undercut',
        body: `${name(o.order.typeId)}: ${o.order.isBuy ? 'top bid is' : 'cheapest seller at'} ${o.competitor.toLocaleString()} ISK vs your ${o.order.price.toLocaleString()}.`,
        tab: 'market',
      });
    }
  }
  return out;
}
