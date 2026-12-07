// Blueprint material-efficiency research: what each ME level costs (time + job fee) and how
// many runs it takes for the saved materials to pay that back.

import type { GameData } from '../data/gameData';
import { materialMultiplier, materialQty, SCC_SURCHARGE, STRUCTURE, type BuildEconomics } from './manufacturing';
import { lvl, SKILL } from './skills';
import type { PriceBook, Settings, Skills } from './types';

/** Time to research from level L-1 to L, as a multiple of the blueprint's level-1 research time. */
export const ME_LEVEL_MULT = [1, 2.38, 5.67, 13.47, 32, 76.19, 180.95, 431, 1025.71, 2438.1];

export interface ResearchStep {
  toMe: number;
  seconds: number; // this level only
  cumulativeSeconds: number; // from current ME
  jobCost: number; // this level only
  cumulativeCost: number;
  /** Material ISK saved per run versus the current ME, at the given batch size. */
  savingPerRun: number;
  /** Runs before the cumulative research cost is recovered. */
  paybackRuns: number | null;
}

export interface ResearchPlan {
  fromMe: number;
  canResearch: boolean;
  reason?: string;
  batchRuns: number;
  steps: ResearchStep[];
}

export function researchPlan(
  data: GameData, econ: BuildEconomics, settings: Settings, skills: Skills, prices: PriceBook, researchIndex: number, batchRuns: number,
): ResearchPlan {
  const bp = econ.bp;
  const owned = econ.owned;
  const fromMe = owned ? owned.me : 0;
  const base = { fromMe, batchRuns, steps: [] as ResearchStep[] };
  if (owned && owned.runs !== -1) return { ...base, canResearch: false, reason: 'Blueprint copies can’t be researched — research the original, then copy it.' };
  if (!bp.meTime) return { ...base, canResearch: false, reason: 'This blueprint can’t be researched.' };
  if (fromMe >= 10) return { ...base, canResearch: false, reason: 'Already fully researched (ME 10).' };

  const st = STRUCTURE[settings.factory.kind];
  const timeMult = (1 - 0.05 * lvl(skills, SKILL.METALLURGY)) * (1 - st.time);
  const eiv = bp.mats.reduce((s, [id, q]) => s + q * (prices.adjusted[id] ?? 0), 0);
  const feeRate = researchIndex * (1 - st.cost) + settings.factory.facilityTaxPct / 100 + SCC_SURCHARGE;
  const unitCost = new Map(econ.materials.map((m) => [m.typeId, m.unitCost]));
  const n = Math.max(1, batchRuns);
  const batchCost = (me: number) => {
    const mult = materialMultiplier(settings, me);
    return bp.mats.reduce((s, [id, q]) => s + materialQty(q, n, mult) * (unitCost.get(id) ?? 0), 0) / n;
  };
  const now = batchCost(fromMe);

  let cumS = 0, cumC = 0;
  for (let me = fromMe + 1; me <= 10; me++) {
    const seconds = bp.meTime * ME_LEVEL_MULT[me - 1] * timeMult;
    const jobCost = eiv * 0.02 * ME_LEVEL_MULT[me - 1] * feeRate;
    cumS += seconds; cumC += jobCost;
    const savingPerRun = now - batchCost(me);
    base.steps.push({
      toMe: me, seconds, cumulativeSeconds: cumS, jobCost, cumulativeCost: cumC, savingPerRun,
      paybackRuns: savingPerRun > 0 ? Math.ceil(cumC / savingPerRun) : null,
    });
  }
  void data;
  return { ...base, canResearch: true };
}
