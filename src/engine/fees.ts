import { lvl, SKILL } from './skills';
import type { Settings, Skills } from './types';

export interface Fees {
  salesTax: number; // fraction
  brokerFee: number; // fraction
  /** Fraction you keep when selling instantly into buy orders. */
  keepInstant: number;
  /** Fraction you keep when listing a sell order. */
  keepList: number;
}

/** Sales tax drops 11% per Accounting level; broker fee drops 0.3 pts per Broker Relations level (NPC stations). */
export function fees(settings: Settings, skills: Skills): Fees {
  const salesTax = (settings.salesTaxBasePct / 100) * (1 - 0.11 * lvl(skills, SKILL.ACCOUNTING));
  const brokerPct = settings.brokerFeeOverridePct ?? Math.max(1, settings.brokerFeeBasePct - 0.3 * lvl(skills, SKILL.BROKER_RELATIONS));
  const brokerFee = brokerPct / 100;
  return { salesTax, brokerFee, keepInstant: 1 - salesTax, keepList: 1 - salesTax - brokerFee };
}
