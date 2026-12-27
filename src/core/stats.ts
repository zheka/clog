import { config, outcomeCategory, type AppConfig } from '../config';
import { getField } from './attempt';
import { formatDay, sessionActivities } from './sessions';
import type { Attempt, Rating, Session } from './types';

/** Relative effort weight per attempt by activity for cross-activity volume. */
export const ACTIVITY_WEIGHTS: Record<string, number> = {
  boulder: 1,
  kilter: 1,
  route: 3,
};

export function attemptWeight(activity: string): number {
  return ACTIVITY_WEIGHTS[activity] ?? 1;
}

/**
 * Whether an attempt counts as "hard": everything except an untagged `flash` or `onsight`.
 */
export function isHardAttempt(attempt: Attempt): boolean {
  const easyFirstGo = attempt.outcome === 'flash' || attempt.outcome === 'onsight';
  const hasHardTags = Array.isArray(attempt.hard) && attempt.hard.length > 0;
  return !easyFirstGo || hasHardTags;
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

/** Natural grade comparator handling numeric, UIAA (`6-`/`6`/`6+`), French (`6a`/`6a+`), V-grades. */
export function compareGrades(a: string, b: string): number {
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

export interface HardTagCount {
  tag: string;
  count: number;
}

/** Most frequent "what was hard" tags across attempts, descending by count then recency. */
export function topHardTags(attempts: readonly Attempt[], limit = 6): HardTagCount[] {
  const stats = new Map<string, { count: number; lastIndex: number }>();
  attempts.forEach((a, i) => {
    if (!a.hard) return;
    for (const tag of a.hard) {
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
  weightedVolume: number;
  hardCount: number;
  hardPct: number;
  durationMinutes: number | null;
  mix: OutcomeMix;
  gradeSpread: ActivityGradeSpread[];
  hardTags: HardTagCount[];
  activities: string[];
}

export function computeSessionStats(session: Session, cfg: AppConfig = config): SessionStats {
  const tries = session.attempts.length;
  let weightedVolume = 0;
  let hardCount = 0;
  for (const a of session.attempts) {
    weightedVolume += attemptWeight(a.activity);
    if (isHardAttempt(a)) hardCount++;
  }
  const hardPct = tries > 0 ? Math.round((hardCount / tries) * 100) : 0;
  return {
    tries,
    weightedVolume,
    hardCount,
    hardPct,
    durationMinutes: sessionDurationMinutes(session),
    mix: computeOutcomeMix(session.attempts),
    gradeSpread: computeGradeSpread(session.attempts, cfg),
    hardTags: topHardTags(session.attempts),
    activities: sessionActivities(session, cfg),
  };
}

export type PeriodRange = '4w' | '8w' | 'all';
export const PERIOD_RANGES: readonly PeriodRange[] = ['4w', '8w', 'all'];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface TimelinePoint {
  sessionId: string;
  timestamp: number;
  /** Position along [startMs, endMs], in [0, 1]. */
  x: number;
  dateLabel: string;
  location: string;
  hardPct: number;
  volume: number;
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
  maxVolume: number;
  ticks: TimelineTick[];
  hardTags: HardTagCount[];
}

/**
 * Computes aligned Intensity (`% hard`) and Volume timeline points over real calendar time for
 * the selected window (`4w`, `8w`, or `all`), plus top hard tags in that window.
 */
export function computePeriodTimeline(
  sessions: readonly Session[],
  range: PeriodRange,
  now = new Date(),
  cfg: AppConfig = config,
): PeriodTimeline {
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
  let maxVolume = 0;
  const points: TimelinePoint[] = inWindow.map((s) => {
    const stats = computeSessionStats(s, cfg);
    const ts = Date.parse(s.startedAt);
    windowAttempts.push(...s.attempts);
    if (stats.weightedVolume > maxVolume) maxVolume = stats.weightedVolume;
    return {
      sessionId: s.id,
      timestamp: ts,
      x: Math.max(0, Math.min(1, (ts - startMs) / span)),
      dateLabel: formatDay(s.startedAt),
      location: s.location,
      hardPct: stats.hardPct,
      volume: stats.weightedVolume,
      tries: stats.tries,
      after: s.after,
    };
  });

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
    maxVolume,
    ticks,
    hardTags: topHardTags(windowAttempts, 6),
  };
}
