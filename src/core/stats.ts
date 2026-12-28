import { config, outcomeCategory, type AppConfig } from '../config';
import { getField } from './attempt';
import { formatDay, sessionActivities } from './sessions';
import type { Attempt, Rating, Session } from './types';

/** Relative total-work weight per attempt by activity for cross-activity Load. */
export const ACTIVITY_WEIGHTS: Record<string, number> = {
  boulder: 1,
  kilter: 1,
  route: 3,
};

export function attemptWeight(activity: string): number {
  return ACTIVITY_WEIGHTS[activity] ?? 1;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Recent window (12 weeks) used to anchor each scale's current max sent grade. */
const BASELINE_DAYS = 84;
/** Cap on projecting above current max sent grade (1.5x at +0.6+ grades). */
const MAX_GRADE_FACTOR = 1.5;

export interface ParsedGrade {
  family: 'v' | 'french' | 'numeric' | 'yds';
  /** Normalized scale where 1.0 ≈ one full boulder-grade step. */
  value: number;
}

const V_GRADE = /^v(\d+)([+-])?$/i;
const FRENCH_GRADE = /^(\d+)([abc])(\+)?$/i;
const NUMERIC_GRADE = /^(\d+)([+-])?$/;
const YDS_GRADE = /^5\.(\d+)([abcd+-])?$/i;

const FRENCH_SUB: Record<string, number> = {
  a: 0,
  'a+': 1,
  b: 2,
  'b+': 3,
  c: 4,
  'c+': 5,
};

const YDS_SUB: Record<string, number> = {
  '-': -0.25,
  a: 0,
  b: 0.25,
  c: 0.5,
  '+': 0.75,
  d: 0.75,
};

function parseSingleGrade(s: string): ParsedGrade | null {
  let m = V_GRADE.exec(s);
  if (m) {
    const sign = m[2] === '+' ? 0.3 : m[2] === '-' ? -0.3 : 0;
    return { family: 'v', value: Number(m[1]) + sign };
  }
  m = FRENCH_GRADE.exec(s);
  if (m) {
    const sub = FRENCH_SUB[`${m[2].toLowerCase()}${m[3] ?? ''}`] ?? 0;
    // 2 French sub-grades (e.g. 6a -> 6b) ≈ 1 full step.
    return { family: 'french', value: Number(m[1]) * 3 + sub / 2 };
  }
  m = YDS_GRADE.exec(s);
  if (m) {
    const sub = m[2] ? (YDS_SUB[m[2].toLowerCase()] ?? 0) : 0;
    return { family: 'yds', value: Number(m[1]) + sub };
  }
  m = NUMERIC_GRADE.exec(s);
  if (m) {
    const sign = m[2] === '+' ? 1 / 3 : m[2] === '-' ? -1 / 3 : 0;
    return { family: 'numeric', value: Number(m[1]) + sign };
  }
  return null;
}

/**
 * Parses common climbing grade strings (including same-family slash split grades like `7/7+`,
 * `6+/7-`, `v4/v5`) onto a numeric scale where 1.0 ≈ one full grade step.
 */
export function parseGradeValue(raw: string): ParsedGrade | null {
  const s = raw.trim();
  const slash = s.indexOf('/');
  if (slash !== -1) {
    const left = parseSingleGrade(s.slice(0, slash).trim());
    const right = parseSingleGrade(s.slice(slash + 1).trim());
    if (left && right && left.family === right.family) {
      return { family: left.family, value: (left.value + right.value) / 2 };
    }
    return null;
  }
  return parseSingleGrade(s);
}

const GRADE_PARTS = /^([a-zA-Z]*)(\d+)(.*)$/;
const SUFFIX_ORDER: Record<string, number> = {
  '-': -1,
  '': 0,
  '+': 1,
  a: 10,
  'a+': 11,
  b: 20,
  'b+': 21,
  c: 30,
  'c+': 31,
};

/** Natural grade comparator handling numeric, UIAA (`6-`/`6`/`6+`), French (`6a`/`6a+`), V-grades, YDS. */
export function compareGrades(a: string, b: string): number {
  const pa = parseGradeValue(a);
  const pb = parseGradeValue(b);
  if (pa && pb && pa.family === pb.family && pa.value !== pb.value) {
    return pa.value - pb.value;
  }
  const ma = GRADE_PARTS.exec(a.trim());
  const mb = GRADE_PARTS.exec(b.trim());
  if (ma && mb && ma[1].toLowerCase() === mb[1].toLowerCase()) {
    const numDiff = Number(ma[2]) - Number(mb[2]);
    if (numDiff !== 0) return numDiff;
    const sa = SUFFIX_ORDER[ma[3].toLowerCase()];
    const sb = SUFFIX_ORDER[mb[3].toLowerCase()];
    if (sa !== undefined && sb !== undefined && sa !== sb) return sa - sb;
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** Scale grouping key: board grades (`kilter`) share one scale; gym scales are per location. */
function scaleKey(activity: string, location: string): string {
  return activity === 'kilter' ? 'kilter' : `${activity}\0${location}`;
}

interface ScaleBaseline {
  /** Parsed numeric max if grades in this scale share one parsed family, else null. */
  family: ParsedGrade['family'] | null;
  maxValue: number;
  /** Ordered rank fallback for arbitrary custom grade labels. */
  ranks: Map<string, number>;
  maxRank: number;
}

export interface GradeBaseline {
  scales: Map<string, ScaleBaseline>;
  /** Reference median session load over the recent 8 weeks (`null` if < 3 sessions). */
  recentMedianLoad: number | null;
}

/**
 * Builds the current recent-max grade baseline per `(activity, location)` (and globally for
 * `kilter`), anchored to max **sent** grade in the last 12 weeks (falling back to all-time sent,
 * then all-time attempted). Measuring every session against this current baseline lets old
 * sessions naturally drop to deload level as you improve.
 */
export function buildGradeBaseline(
  sessions: readonly Session[],
  now = new Date(),
  cfg: AppConfig = config,
): GradeBaseline {
  let latestMs = now.getTime();
  for (const s of sessions) {
    const t = Date.parse(s.startedAt);
    if (t > latestMs) latestMs = t;
  }
  const cutoffMs = latestMs - BASELINE_DAYS * DAY_MS;

  interface Bucket {
    allGrades: Set<string>;
    recentSent: string[];
    allSent: string[];
    allAttempted: string[];
  }
  const buckets = new Map<string, Bucket>();

  for (const s of sessions) {
    const sMs = Date.parse(s.startedAt);
    const recent = sMs >= cutoffMs;
    for (const a of s.attempts) {
      const grade = getField(a, 'grade');
      if (!grade) continue;
      const key = scaleKey(a.activity, s.location);
      let b = buckets.get(key);
      if (!b) {
        b = { allGrades: new Set(), recentSent: [], allSent: [], allAttempted: [] };
        buckets.set(key, b);
      }
      b.allGrades.add(grade);
      b.allAttempted.push(grade);
      if (outcomeCategory(a.outcome, cfg) === 'success') {
        b.allSent.push(grade);
        if (recent) b.recentSent.push(grade);
      }
    }
  }

  const dominantFamily = (grades: readonly string[]): ParsedGrade['family'] | null => {
    const counts = new Map<ParsedGrade['family'], number>();
    for (const g of grades) {
      const p = parseGradeValue(g);
      if (p) counts.set(p.family, (counts.get(p.family) ?? 0) + 1);
    }
    let best: ParsedGrade['family'] | null = null;
    let bestCount = 0;
    for (const [fam, count] of counts) {
      if (count > bestCount) {
        best = fam;
        bestCount = count;
      }
    }
    return best;
  };

  const scales = new Map<string, ScaleBaseline>();
  for (const [key, b] of buckets.entries()) {
    const ordered = [...b.allGrades].sort(compareGrades);
    const ranks = new Map(ordered.map((g, idx) => [g, idx]));

    const pool =
      b.recentSent.length > 0 ? b.recentSent : b.allSent.length > 0 ? b.allSent : b.allAttempted;

    const family = dominantFamily(pool) ?? dominantFamily(b.allAttempted);

    let maxRank = 0;
    let maxValue = 0;
    if (family !== null) {
      const inFamily = (grades: readonly string[]) =>
        grades
          .map((g) => parseGradeValue(g))
          .filter((p): p is ParsedGrade => p !== null && p.family === family);
      const anchor = inFamily(pool);
      const source = anchor.length > 0 ? anchor : inFamily(b.allAttempted);
      maxValue = source[0].value;
      for (let i = 1; i < source.length; i++) {
        if (source[i].value > maxValue) maxValue = source[i].value;
      }
    } else {
      maxRank = ranks.get(pool[0]) ?? 0;
      for (let i = 1; i < pool.length; i++) {
        const r = ranks.get(pool[i]) ?? 0;
        if (r > maxRank) maxRank = r;
      }
    }

    scales.set(key, { family, maxValue, ranks, maxRank });
  }

  const base: GradeBaseline = { scales, recentMedianLoad: null };

  // Compute recent 8-week median load for the Home baseline reference line.
  const loadCutoffMs = latestMs - 56 * DAY_MS;
  const recentLoads = sessions
    .filter((s) => s.attempts.length > 0 && Date.parse(s.startedAt) >= loadCutoffMs)
    .map((s) => computeSessionLoad(s, base, cfg).load)
    .sort((a, b) => a - b);

  if (recentLoads.length >= 3) {
    const mid = Math.floor(recentLoads.length / 2);
    const med =
      recentLoads.length % 2 === 1
        ? recentLoads[mid]
        : (recentLoads[mid - 1] + recentLoads[mid]) / 2;
    base.recentMedianLoad = round1(med);
  }

  return base;
}

function gradeDelta(attempt: Attempt, location: string, baseline: GradeBaseline): number {
  const grade = getField(attempt, 'grade');
  if (!grade) return 0;
  const scale = baseline.scales.get(scaleKey(attempt.activity, location));
  if (!scale) return 0;
  if (scale.family !== null) {
    const parsed = parseGradeValue(grade);
    if (parsed && parsed.family === scale.family) return parsed.value - scale.maxValue;
    return 0;
  }
  const rank = scale.ranks.get(grade);
  return rank !== undefined ? rank - scale.maxRank : 0;
}

/**
 * Exponential grade weight relative to current recent max:
 * `0` (at max) -> `1.0`, `-1` -> `0.5`, `-2` -> `0.25`, `-3` -> `0.125`;
 * projecting above max scales up smoothly to `MAX_GRADE_FACTOR` (`1.5`).
 */
export function gradeFactor(delta: number): number {
  return Math.min(MAX_GRADE_FACTOR, Math.pow(2, delta));
}

export interface AttemptEffort {
  /** Contribution to session Load (activity-weighted exponential grade work). */
  load: number;
  /** Grade-level difficulty (`1.0` = current max, `0.5` = 1 grade below, `> 1.0` = projecting). */
  difficulty: number;
}

/**
 * Computes an attempt's Load and Difficulty relative to the current recent max:
 * - `onsight`/`flash`/`send`: `1.0 × g(Δ)` at full grade difficulty;
 * - `fail`: `0.8 × g(Δ)` at full grade difficulty;
 * - `working` with tags (worked a crux): `0.5 × g(Δ)` at full grade difficulty;
 * - `working` without tags (checking holds / slow rehearsal): `0.25 × g(Δ)` and low difficulty.
 */
export function attemptEffort(
  attempt: Attempt,
  location: string,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): AttemptEffort {
  const g = gradeFactor(gradeDelta(attempt, location, baseline));
  const w = attemptWeight(attempt.activity);
  const cat = outcomeCategory(attempt.outcome, cfg);
  if (cat === 'success') {
    return { load: w * g, difficulty: g };
  }
  if (cat === 'failure') {
    return { load: w * 0.8 * g, difficulty: g };
  }
  const hasTags = Array.isArray(attempt.tags) && attempt.tags.length > 0;
  if (hasTags) {
    return { load: w * 0.5 * g, difficulty: g };
  }
  return { load: w * 0.25 * g, difficulty: 0.25 * g };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function computeSessionLoad(
  session: Session,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): { load: number; difficultyPct: number } {
  if (session.attempts.length === 0) return { load: 0, difficultyPct: 0 };
  let totalLoad = 0;
  let weightedDifficulty = 0;
  for (const a of session.attempts) {
    const e = attemptEffort(a, session.location, baseline, cfg);
    totalLoad += e.load;
    weightedDifficulty += e.load * e.difficulty;
  }
  const difficulty = totalLoad > 0 ? weightedDifficulty / totalLoad : 0;
  return {
    load: round1(totalLoad),
    difficultyPct: Math.round(difficulty * 100),
  };
}

export interface OutcomeMix {
  /** `onsight` + `flash`. */
  flash: number;
  send: number;
  fail: number;
  working: number;
  total: number;
}

export function computeOutcomeMix(attempts: readonly Attempt[]): OutcomeMix {
  let flash = 0;
  let send = 0;
  let fail = 0;
  let working = 0;
  for (const a of attempts) {
    if (a.outcome === 'onsight' || a.outcome === 'flash') flash++;
    else if (a.outcome === 'send') send++;
    else if (a.outcome === 'fail') fail++;
    else working++;
  }
  return { flash, send, fail, working, total: attempts.length };
}

/**
 * Session duration in minutes computed from attempts (first/start to last attempt), never from
 * when `after` was tapped. Returns `null` when the session has 0 attempts.
 */
export function sessionDurationMinutes(session: Session): number | null {
  if (session.attempts.length === 0) return null;
  let first = Date.parse(session.startedAt);
  let last = -Infinity;
  for (const a of session.attempts) {
    const t = Date.parse(a.loggedAt);
    if (t < first) first = t;
    if (t > last) last = t;
  }
  if (!Number.isFinite(first) || !Number.isFinite(last)) return null;
  return Math.max(0, Math.round((last - first) / 60_000));
}

export function formatDuration(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export interface GradeSpreadItem {
  grade: string;
  sent: number;
  tries: number;
}

export interface ActivityGradeSpread {
  activity: string;
  grades: GradeSpreadItem[];
}

/** Per-activity `sent/tries` breakdown per grade, ordered by config activity order & natural grade. */
export function computeGradeSpread(
  attempts: readonly Attempt[],
  cfg: AppConfig = config,
): ActivityGradeSpread[] {
  const byActivity = new Map<string, Map<string, { sent: number; tries: number }>>();
  for (const a of attempts) {
    const grade = getField(a, 'grade');
    if (!grade) continue;
    let grades = byActivity.get(a.activity);
    if (!grades) {
      grades = new Map();
      byActivity.set(a.activity, grades);
    }
    const entry = grades.get(grade) ?? { sent: 0, tries: 0 };
    entry.tries++;
    if (outcomeCategory(a.outcome, cfg) === 'success') entry.sent++;
    grades.set(grade, entry);
  }

  const order = cfg.activities.map((a) => a.name);
  const activities = [...byActivity.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  return activities.map((activity) => {
    const grades = [...byActivity.get(activity)!.entries()]
      .sort(([ga], [gb]) => compareGrades(ga, gb))
      .map(([grade, stats]) => ({ grade, ...stats }));
    return { activity, grades };
  });
}

export interface TagCount {
  tag: string;
  count: number;
}

/** Most frequent tags across attempts, descending by count then recency. */
export function topTags(attempts: readonly Attempt[], limit = 6): TagCount[] {
  const stats = new Map<string, { count: number; lastIndex: number }>();
  attempts.forEach((a, i) => {
    if (!a.tags) return;
    for (const tag of a.tags) {
      const prev = stats.get(tag);
      stats.set(tag, { count: (prev?.count ?? 0) + 1, lastIndex: i });
    }
  });
  return [...stats.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].lastIndex - a[1].lastIndex)
    .slice(0, limit)
    .map(([tag, { count }]) => ({ tag, count }));
}

export interface SessionStats {
  tries: number;
  /** Grade-weighted total training output relative to current recent max. */
  load: number;
  /** Load-weighted grade difficulty as % of current recent max (`100` = at max). */
  difficultyPct: number;
  durationMinutes: number | null;
  mix: OutcomeMix;
  gradeSpread: ActivityGradeSpread[];
  tags: TagCount[];
  activities: string[];
}

export function computeSessionStats(
  session: Session,
  baseline?: GradeBaseline,
  cfg: AppConfig = config,
): SessionStats {
  const base = baseline ?? buildGradeBaseline([session], new Date(), cfg);
  const { load, difficultyPct } = computeSessionLoad(session, base, cfg);
  return {
    tries: session.attempts.length,
    load,
    difficultyPct,
    durationMinutes: sessionDurationMinutes(session),
    mix: computeOutcomeMix(session.attempts),
    gradeSpread: computeGradeSpread(session.attempts, cfg),
    tags: topTags(session.attempts),
    activities: sessionActivities(session, cfg),
  };
}

export type PeriodRange = '4w' | '8w' | 'all';
export const PERIOD_RANGES: readonly PeriodRange[] = ['4w', '8w', 'all'];

export interface TimelinePoint {
  sessionId: string;
  timestamp: number;
  /** Position along [startMs, endMs], in [0, 1]. */
  x: number;
  dateLabel: string;
  location: string;
  load: number;
  difficultyPct: number;
  tries: number;
  after?: Rating;
}

export interface TimelineTick {
  x: number;
  label: string;
}

export interface PeriodTimeline {
  range: PeriodRange;
  startMs: number;
  endMs: number;
  points: TimelinePoint[];
  maxLoad: number;
  maxDifficultyPct: number;
  recentMedianLoad: number | null;
  ticks: TimelineTick[];
  tags: TagCount[];
}

/**
 * Computes aligned Difficulty (`% max`) and Load timeline points over real calendar time for
 * the selected window (`4w`, `8w`, or `all`), anchored to the current recent max across all
 * sessions so progression and deloads are visible together.
 */
export function computePeriodTimeline(
  sessions: readonly Session[],
  range: PeriodRange,
  now = new Date(),
  cfg: AppConfig = config,
  precomputedBaseline?: GradeBaseline,
): PeriodTimeline {
  const baseline = precomputedBaseline ?? buildGradeBaseline(sessions, now, cfg);
  const nonEmpty = sessions
    .filter((s) => s.attempts.length > 0)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  const latestSessionMs =
    nonEmpty.length > 0 ? Date.parse(nonEmpty[nonEmpty.length - 1].startedAt) : now.getTime();
  const endMs = Math.max(now.getTime(), latestSessionMs);

  let startMs: number;
  if (range === '4w') {
    startMs = endMs - 28 * DAY_MS;
  } else if (range === '8w') {
    startMs = endMs - 56 * DAY_MS;
  } else {
    const earliest = nonEmpty.length > 0 ? Date.parse(nonEmpty[0].startedAt) : endMs - 28 * DAY_MS;
    // Ensure a readable calendar span even when all data falls on a single day.
    startMs = Math.min(earliest, endMs - 7 * DAY_MS);
  }

  const span = Math.max(endMs - startMs, DAY_MS);
  const inWindow =
    range === 'all' ? nonEmpty : nonEmpty.filter((s) => Date.parse(s.startedAt) >= startMs);

  const windowAttempts: Attempt[] = [];
  let maxLoad = baseline.recentMedianLoad ?? 0;
  let peakDifficulty = 100;
  const points: TimelinePoint[] = inWindow.map((s) => {
    const stats = computeSessionStats(s, baseline, cfg);
    const ts = Date.parse(s.startedAt);
    windowAttempts.push(...s.attempts);
    if (stats.load > maxLoad) maxLoad = stats.load;
    if (stats.difficultyPct > peakDifficulty) peakDifficulty = stats.difficultyPct;
    return {
      sessionId: s.id,
      timestamp: ts,
      x: Math.max(0, Math.min(1, (ts - startMs) / span)),
      dateLabel: formatDay(s.startedAt),
      location: s.location,
      load: stats.load,
      difficultyPct: stats.difficultyPct,
      tries: stats.tries,
      after: s.after,
    };
  });

  // Round Difficulty ceiling cleanly to multiples of 25% (at least 100%).
  const maxDifficultyPct = Math.max(100, Math.ceil(peakDifficulty / 25) * 25);

  // 4 evenly spaced calendar ticks along [startMs, endMs].
  const tickCount = 4;
  const ticks: TimelineTick[] = [];
  for (let i = 0; i < tickCount; i++) {
    const frac = i / (tickCount - 1);
    const ms = startMs + frac * span;
    ticks.push({ x: frac, label: formatDay(new Date(ms).toISOString()) });
  }

  return {
    range,
    startMs,
    endMs,
    points,
    maxLoad,
    maxDifficultyPct,
    recentMedianLoad: baseline.recentMedianLoad,
    ticks,
    tags: topTags(windowAttempts, 6),
  };
}
