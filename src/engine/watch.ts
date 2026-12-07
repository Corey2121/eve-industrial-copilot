// Price watchlist: rules on hub prices or build margins, evaluated on every price refresh.

import { buyPrice, sellPrice } from './pricing';
import type { PriceBook, WatchRule } from './types';

export interface WatchStatus {
  rule: WatchRule;
  current: number | null;
  triggered: boolean;
  /** Human-readable condition, e.g. "buy orders ≥ 1.2M". */
  condition: string;
  series?: number[];
}

export const WATCH_LABEL: Record<WatchRule['kind'], string> = {
  sellAbove: 'Instant-sell price rises above',
  buyBelow: 'Lowest sell order drops below',
  marginAbove: 'Build margin above (%)',
};

export function evaluateWatch(rules: WatchRule[], prices: PriceBook, marginFor: (typeId: number) => number | null): WatchStatus[] {
  return rules.map((rule) => {
    let current: number | null;
    if (rule.kind === 'sellAbove') current = buyPrice(prices, rule.typeId) || null;
    else if (rule.kind === 'buyBelow') current = sellPrice(prices, rule.typeId) || null;
    else current = marginFor(rule.typeId);
    const triggered = current != null && (rule.kind === 'buyBelow' ? current <= rule.value : current >= rule.value);
    return { rule, current, triggered, condition: WATCH_LABEL[rule.kind], series: prices.history[rule.typeId]?.series };
  });
}

export function newRule(typeId: number, kind: WatchRule['kind'], value: number): WatchRule {
  return { id: `${typeId}-${kind}-${Date.now().toString(36)}`, typeId, kind, value, createdAt: Date.now() };
}
