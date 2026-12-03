import type { Fees } from './fees';
import type { PriceBook } from './types';

export interface PriceCtx {
  prices: PriceBook;
  fees: Fees;
}

/** Best price you can sell `typeId` for instantly (into buy orders), before fees. */
export function buyPrice(p: PriceBook, typeId: number): number {
  return p.quotes[typeId]?.buy || 0;
}
/** Price you would pay to buy instantly (from sell orders), or list at. */
export function sellPrice(p: PriceBook, typeId: number): number {
  return p.quotes[typeId]?.sell || p.adjusted[typeId] || 0;
}
export function hasQuote(p: PriceBook, typeId: number): boolean {
  return Boolean(p.quotes[typeId]?.buy || p.quotes[typeId]?.sell);
}

/** Net ISK per unit you'd receive selling now (instant) or by listing, after tax/broker. */
export function netSale(ctx: PriceCtx, typeId: number, mode: 'instant' | 'list'): number {
  if (mode === 'instant') return buyPrice(ctx.prices, typeId) * ctx.fees.keepInstant;
  return sellPrice(ctx.prices, typeId) * ctx.fees.keepList;
}
