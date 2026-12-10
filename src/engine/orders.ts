// Your market orders vs the competition at the same station: are you still the best price?

import type { MarketOrder } from './types';

export interface BookRow { order_id: number; price: number; is_buy_order: boolean; location_id: number; volume_remain: number }

export interface OrderStatus {
  order: MarketOrder;
  /** Best competing price at the same location (lowest sell / highest buy), null if none. */
  competitor: number | null;
  /** 1 = you are the best price. */
  rank: number;
  undercut: boolean;
  /** How far the competitor is past you, in ISK (positive when undercut). */
  gap: number;
  /** One tick better than the competitor (EVE prices have 4 significant digits). */
  suggested: number | null;
  daysLeft: number;
  checkedAt: number;
}

/** Smallest price step allowed at this price (EVE keeps 4 significant digits). */
export function priceTick(p: number): number {
  if (p <= 0) return 0.01;
  return Math.max(0.01, Math.pow(10, Math.floor(Math.log10(p)) - 3));
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

export function assessOrder(order: MarketOrder, book: BookRow[], now = Date.now()): OrderStatus {
  const rivals = book.filter((b) => b.location_id === order.locationId && b.is_buy_order === order.isBuy && b.order_id !== order.orderId && b.volume_remain > 0);
  const better = (a: number, b: number) => (order.isBuy ? a > b : a < b);
  const competitor = rivals.length
    ? rivals.reduce((best, r) => (better(r.price, best) ? r.price : best), rivals[0].price)
    : null;
  const rank = 1 + rivals.filter((r) => better(r.price, order.price)).length;
  const undercut = competitor != null && better(competitor, order.price);
  let suggested: number | null = null;
  if (undercut && competitor != null) {
    const step = priceTick(competitor);
    suggested = roundTo(order.isBuy ? competitor + step : competitor - step, step);
    suggested = Number(suggested.toFixed(2));
  }
  const expires = Date.parse(order.issued) + order.duration * 86400e3;
  return {
    order, competitor, rank, undercut, gap: competitor == null ? 0 : Math.abs(order.price - competitor) * (undercut ? 1 : -1),
    suggested, daysLeft: Math.max(0, (expires - now) / 86400e3), checkedAt: now,
  };
}
