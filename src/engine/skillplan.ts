// Skill plan export and attribute advice (neural remap, training implants).

import type { GameData, Req } from '../data/gameData';
import { spForLevel } from './skills';
import type { Attributes, Skills } from './types';

export type AttrKey = keyof Attributes;
export const ATTRS: AttrKey[] = ['perception', 'memory', 'willpower', 'intelligence', 'charisma'];
const ATTR_ID: Record<number, AttrKey> = { 164: 'charisma', 165: 'intelligence', 166: 'memory', 167: 'perception', 168: 'willpower' };
/** Implant slot for each attribute (+1…+5 training implants). */
export const ATTR_SLOT: Record<AttrKey, number> = { perception: 1, memory: 2, willpower: 3, intelligence: 4, charisma: 5 };
const BASE_MIN = 17, BASE_TOTAL = 99; // each base attribute is 17–27

/** Steps from the top plan items, in order, without repeats. */
export function combinePlan(stepLists: Req[][]): Req[] {
  // Each item's steps already start from your trained level, prerequisites first.
  const seen = new Set<string>();
  const out: Req[] = [];
  for (const list of stepLists) {
    for (const [id, l] of list) {
      const k = `${id}:${l}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([id, l]);
    }
  }
  return out;
}

/** Text EVE's skill queue / skill plan import accepts: one "Skill Name Level" per line. */
export function exportPlan(data: GameData, steps: Req[], roman = false): string {
  const R = ['', 'I', 'II', 'III', 'IV', 'V'];
  return steps.map(([id, l]) => `${data.skills.get(id)?.name ?? id} ${roman ? R[l] : l}`).join('\n');
}

/** Skillpoints still needed per (primary, secondary) attribute pair. */
function spByPair(data: GameData, skills: Skills, steps: Req[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, l] of steps) {
    const s = data.skills.get(id);
    const rank = s?.rank ?? 1;
    let need = spForLevel(rank, l) - spForLevel(rank, l - 1);
    const cur = skills[id];
    if (cur && cur.level === l - 1) need = Math.max(0, need - Math.max(0, cur.sp - spForLevel(rank, l - 1)));
    const key = `${ATTR_ID[s?.primary ?? 165] ?? 'intelligence'}|${ATTR_ID[s?.secondary ?? 166] ?? 'memory'}`;
    m.set(key, (m.get(key) ?? 0) + need);
  }
  return m;
}

function secondsFor(pairs: Map<string, number>, a: Attributes, alpha: boolean): number {
  let t = 0;
  for (const [k, sp] of pairs) {
    const [p, s] = k.split('|') as [AttrKey, AttrKey];
    t += (sp / ((a[p] + a[s] / 2) * (alpha ? 0.5 : 1))) * 60;
  }
  return t;
}

const add = (a: Attributes, b: Partial<Attributes>): Attributes =>
  Object.fromEntries(ATTRS.map((k) => [k, a[k] + (b[k] ?? 0)])) as unknown as Attributes;

/** Attribute bonus from implants you have plugged in. */
export function implantBonus(data: GameData, implantIds: number[]): Partial<Attributes> {
  const out: Partial<Attributes> = {};
  for (const id of implantIds) {
    for (const [k, v] of Object.entries(data.implantById.get(id)?.bonus ?? {})) out[k as AttrKey] = (out[k as AttrKey] ?? 0) + v;
  }
  return out;
}

/**
 * ESI's attributes include implants. Base attributes (what a remap redistributes) always sum to 99,
 * so subtract implants when that makes them add up; otherwise assume ESI reported base values.
 */
export function baseAttributes(effective: Attributes, bonus: Partial<Attributes>): { base: Attributes; effective: Attributes } {
  const minus = add(effective, Object.fromEntries(Object.entries(bonus).map(([k, v]) => [k, -(v ?? 0)])));
  const sum = (a: Attributes) => ATTRS.reduce((s, k) => s + a[k], 0);
  if (sum(minus) === BASE_TOTAL) return { base: minus, effective };
  if (sum(effective) === BASE_TOTAL) return { base: effective, effective: add(effective, bonus) };
  return { base: minus, effective };
}

export interface AttributeAdvice {
  steps: Req[];
  currentSeconds: number;
  /** Your attributes before implants, and with them. */
  base: Attributes;
  effective: Attributes;
  remap: { base: Attributes; seconds: number; saved: number } | null;
  implants: { attr: AttrKey; implantId: number; name: string; bonus: number; price: number | null; saved: number; iskPerDaySaved: number | null }[];
  /** Which attributes the plan leans on, by share of SP (primary counts double). */
  weights: { attr: AttrKey; share: number }[];
}

export function attributeAdvice(
  data: GameData, skills: Skills, effective: Attributes, implantIds: number[], steps: Req[],
  priceOf: (typeId: number) => number | null, alpha = false,
): AttributeAdvice {
  const pairs = spByPair(data, skills, steps);
  const bonus = implantBonus(data, implantIds);
  const { base, effective: eff } = baseAttributes(effective, bonus);
  const currentSeconds = secondsFor(pairs, eff, alpha);

  // Best remap: every base distribution (17–27 each, total 99) — 14 points over 5 attributes.
  let best: { base: Attributes; seconds: number } | null = null;
  for (let p = 0; p <= 10; p++) for (let m = 0; m <= 10 && p + m <= 14; m++) for (let w = 0; w <= 10 && p + m + w <= 14; w++) {
    for (let i = 0; i <= 10 && p + m + w + i <= 14; i++) {
      const c = 14 - p - m - w - i;
      if (c > 10) continue;
      const b: Attributes = { perception: BASE_MIN + p, memory: BASE_MIN + m, willpower: BASE_MIN + w, intelligence: BASE_MIN + i, charisma: BASE_MIN + c };
      const s = secondsFor(pairs, add(b, bonus), alpha);
      if (!best || s < best.seconds - 1e-6) best = { base: b, seconds: s };
    }
  }
  const remap = best && currentSeconds - best.seconds > 3600 ? { ...best, saved: currentSeconds - best.seconds } : null;

  // Implants: for each attribute, the best-value standard training implant above what you have.
  const implants: AttributeAdvice['implants'] = [];
  const training = [...data.implantById.values()].filter((x) => x.market && /^(Limited )?(Ocular Filter|Memory Augmentation|Neural Boost|Cybernetic Subprocessor|Social Adaptation Chip)/.test(x.name));
  const after = best ? add(best.base, bonus) : eff;
  for (const attr of ATTRS) {
    const plugged = bonus[attr] ?? 0;
    let pick: AttributeAdvice['implants'][number] | null = null;
    for (const imp of training) {
      const v = imp.bonus[attr] ?? 0;
      if (v <= plugged) continue;
      const saved = secondsFor(pairs, after, alpha) - secondsFor(pairs, add(after, { [attr]: v - plugged }), alpha);
      const price = priceOf(imp.id);
      const iskPerDaySaved = price != null && saved > 0 ? price / (saved / 86400) : null;
      const cand = { attr, implantId: imp.id, name: imp.name, bonus: v, price, saved, iskPerDaySaved };
      if (saved < 3600) continue;
      if (!pick || (cand.iskPerDaySaved ?? Infinity) < (pick.iskPerDaySaved ?? Infinity)) pick = cand;
    }
    if (pick) implants.push(pick);
  }
  implants.sort((a, b) => b.saved - a.saved);

  const w = new Map<AttrKey, number>();
  let tot = 0;
  for (const [k, sp] of pairs) {
    const [p, s] = k.split('|') as [AttrKey, AttrKey];
    w.set(p, (w.get(p) ?? 0) + sp); w.set(s, (w.get(s) ?? 0) + sp / 2); tot += sp * 1.5;
  }
  const weights = ATTRS.map((attr) => ({ attr, share: tot ? (w.get(attr) ?? 0) / tot : 0 })).filter((x) => x.share > 0).sort((a, b) => b.share - a.share);

  return { steps, currentSeconds, base, effective: eff, remap, implants, weights };
}
