import type { GameData, Req } from '../data/gameData';
import type { Attributes, Skills } from './types';

export const SKILL = {
  MINING: 3386,
  ASTROGEOLOGY: 3410,
  MINING_UPGRADES: 22578,
  MINING_FRIGATE: 32918,
  MINING_DESTROYER: 89241,
  EXPEDITION_FRIGATES: 33856,
  MINING_BARGE: 17940,
  EXHUMERS: 22551,
  REPROCESSING: 3385,
  REPROCESSING_EFFICIENCY: 3389,
  INDUSTRY: 3380,
  ADVANCED_INDUSTRY: 3388,
  MASS_PRODUCTION: 3387,
  ADVANCED_MASS_PRODUCTION: 24625,
  SCIENCE: 3402,
  ACCOUNTING: 16622,
  BROKER_RELATIONS: 3446,
  COMMAND_CENTER_UPGRADES: 2505,
  INTERPLANETARY_CONSOLIDATION: 2495,
  PLANETOLOGY: 2406,
  REMOTE_SENSING: 13279,
  ICE_HARVESTING: 16281,
  ICE_PROCESSING: 18025,
  GAS_CLOUD_HARVESTING: 25544,
  METALLURGY: 3409,
  RESEARCH: 3403,
} as const;

/** Moon ore reprocessing skills: Ubiquitous, Common, Uncommon, Rare, Exceptional. */
export const MOON_PROCESSING = [46152, 46153, 46154, 46155, 46156] as const;

// Character attribute IDs used by skills' primary/secondary attributes
const ATTR_KEY: Record<number, keyof Attributes> = {
  164: 'charisma', 165: 'intelligence', 166: 'memory', 167: 'perception', 168: 'willpower',
};

export function lvl(skills: Skills, id: number): number {
  return skills[id]?.level ?? 0;
}

export function meets(skills: Skills, req: Req[]): boolean {
  return req.every(([id, l]) => lvl(skills, id) >= l);
}

/** Total skillpoints needed to reach `level` for a skill of the given rank. */
export function spForLevel(rank: number, level: number): number {
  if (level <= 0) return 0;
  return Math.ceil(250 * rank * Math.pow(Math.sqrt(32), level - 1) - 1e-6);
}

export function spPerMinute(data: GameData, skillId: number, attrs: Attributes, alpha = false): number {
  const s = data.skills.get(skillId);
  if (!s) return 30;
  const p = attrs[ATTR_KEY[s.primary ?? 165] ?? 'intelligence'];
  const sec = attrs[ATTR_KEY[s.secondary ?? 166] ?? 'memory'];
  const rate = p + sec / 2;
  return alpha ? rate / 2 : rate;
}

/**
 * Expands requirements into the ordered list of individual skill levels you are missing
 * (prerequisites first). E.g. "Mining Barge I" → [Industry IV, Industry V, Astrogeology III, ...].
 */
export function missingSteps(data: GameData, skills: Skills, reqs: Req[]): Req[] {
  const planned = new Map<number, number>(); // skillId → level planned so far
  const out: Req[] = [];
  const have = (id: number) => Math.max(lvl(skills, id), planned.get(id) ?? 0);
  const visit = (id: number, level: number, depth: number) => {
    if (depth > 20 || have(id) >= level) return;
    const info = data.skills.get(id);
    // Prerequisites of the skill must be met before level 1
    for (const [pid, pl] of info?.req ?? []) visit(pid, pl, depth + 1);
    for (let l = have(id) + 1; l <= level; l++) {
      out.push([id, l]);
      planned.set(id, l);
    }
  };
  for (const [id, l] of reqs) visit(id, l, 0);
  return out;
}

/** Seconds to train the given steps, accounting for SP already in a partially trained level. */
export function trainingSeconds(data: GameData, skills: Skills, attrs: Attributes, steps: Req[], alpha = false): number {
  let total = 0;
  for (const [id, l] of steps) {
    const rank = data.skills.get(id)?.rank ?? 1;
    let need = spForLevel(rank, l) - spForLevel(rank, l - 1);
    const cur = skills[id];
    if (cur && cur.level === l - 1) {
      const already = cur.sp - spForLevel(rank, l - 1);
      if (already > 0) need = Math.max(0, need - already);
    }
    total += (need / spPerMinute(data, id, attrs, alpha)) * 60;
  }
  return total;
}

export function withSteps(skills: Skills, steps: Req[]): Skills {
  const next: Skills = { ...skills };
  for (const [id, l] of steps) {
    if ((next[id]?.level ?? 0) < l) next[id] = { level: l, sp: next[id]?.sp ?? 0 };
  }
  return next;
}

export const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V'];

export function stepLabel(data: GameData, [id, l]: Req): string {
  return `${data.skills.get(id)?.name ?? `Skill ${id}`} ${ROMAN[l] ?? l}`;
}

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds)) return '—';
  const m = Math.round(seconds / 60);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${mm}m`;
  return `${mm}m`;
}
