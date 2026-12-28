import { config, outcomeCategory, type AppConfig } from '../config';
import { getField } from './attempt';
import { formatDay, sessionActivities } from './sessions';
import type { Attempt, Category, Rating, Session } from './types';

/** Relative total-work weight per attempt by activity for cross-activity Load & Volume. */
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
/** Recent window (8 weeks) used for median Load / Volume reference lines. */
const MEDIAN_WINDOW_DAYS = 56;
/** Grace window after an old gym's last visit when matching contemporaneous benchmarks. */
const AGING_GRACE_DAYS = 14;
/** Cap on projecting above current max sent grade (1.5x at +0.6+ grades). */
const MAX_GRADE_FACTOR = 1.5;

export type IntensityZone = 'easy' | 'capacity' | 'strength' | 'project';
export const INTENSITY_ZONES: readonly IntensityZone[] = [
  'easy',
  'capacity',
  'strength',
  'project',
];

export type StandardSystem = 'v' | 'french' | 'yds' | 'uiaa';

export interface ParsedGrade {
  family: 'v' | 'french' | 'numeric' | 'yds';
  /** Normalized scale where 1.0 ≈ one full boulder-grade step. */
  value: number;
}

export interface LogisticCurve {
  a: number;
  b: number;
}

export interface ActivityOutcomeCurves {
  send: LogisticCurve;
  flash: LogisticCurve;
}

const DEFAULT_BOULDER_CURVES: ActivityOutcomeCurves = {
  send: { a: -2.0, b: -1.6 },
  flash: { a: -3.4, b: -1.8 },
};

const DEFAULT_ROUTE_CURVES: ActivityOutcomeCurves = {
  send: { a: -1.1, b: -2.0 },
  flash: { a: -2.9, b: -2.2 },
};

function defaultCurves(activity: string): ActivityOutcomeCurves {
  return activity === 'route' ? DEFAULT_ROUTE_CURVES : DEFAULT_BOULDER_CURVES;
}

const V_GRADE = /^v(\d+)([+-])?$/i;
const FRENCH_GRADE = /^(\d+)([abc])(\+)?$/i;
const NUMERIC_GRADE = /^(\d+)([+-])?$/;
const YDS_GRADE = /^5\.(\d+)([abcd+-])?$/i;
/** Numbered color / labelled numeric grades like `7 - grey`, `6: brown`, `5 (blue)`, `7-grey`. */
const NUMBERED_COLOR_GRADE = /^(\d+)([+-])?(?:\s*[-:–—]\s*|\s*\(\s*|\s+)[a-zA-Z\p{L}]/u;
/** Pure UIAA grades with `+`, `-`, or `/` modifiers (never matches `7 - grey` separator dashes). */
const UIAA_MARKED_GRADE = /^\d+[+-]$|^\d+[+-]?\s*\/\s*\d+[+-]?$/;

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
  m = NUMBERED_COLOR_GRADE.exec(s);
  if (m) {
    const sign = m[2] === '+' ? 1 / 3 : m[2] === '-' ? -1 / 3 : 0;
    return { family: 'numeric', value: Number(m[1]) + sign };
  }
  return null;
}

/**
 * Parses common climbing grade strings (including same-family slash split grades like `7/7+`,
 * `6+/7-`, `v4/v5`, and numbered-color prefixes like `7 - grey`, `6: brown`, `5 (blue)`) onto a
 * numeric scale where 1.0 ≈ one full grade step.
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
export function scaleKey(activity: string, location: string): string {
  return activity === 'kilter' ? 'kilter' : `${activity}\0${location}`;
}

export interface ScaleBaseline {
  /** Parsed numeric family if grades in this scale share one dominant family, else null. */
  family: ParsedGrade['family'] | null;
  /** Recognized cross-gym standard system, or null for gym-local circuits. */
  standardSystem: StandardSystem | null;
  /** Calibrated `M_L` anchor where Δ = 0 (on parsed scale when `family !== null`). */
  maxValue: number;
  /** Ordered rank map (inferred pairwise+hardness order for opaque/color grades, natural otherwise). */
  ranks: Map<string, number>;
  /** Distinct grades in ascending order (inferred order for opaque/color grades). */
  orderedGrades: string[];
  /** Calibrated `M_L` anchor on the rank scale when `family === null`. */
  maxRank: number;
  /** Whether this scale qualified as a benchmark (≥2 sessions, ≥3 fails, ≥1 send). */
  isBenchmark: boolean;
  /** Most recent observed grade label per numeric value (e.g. `7` -> `"7 - grey"`). */
  gradeLabels: Map<number, string>;
}

export interface GradeBaseline {
  scales: Map<string, ScaleBaseline>;
  /** Fitted (MAP) or default per-activity logistic outcome curves. */
  curves: Map<string, ActivityOutcomeCurves>;
  /** Reference median session Load over the recent 8 weeks (`null` if < 3 sessions). */
  recentMedianLoad: number | null;
  /** Reference median session Volume over the recent 8 weeks (`null` if < 3 sessions). */
  recentMedianVolume: number | null;
}

interface ScaleAttemptRecord {
  sessionId: string;
  sessionMs: number;
  grade: string;
  category: Category;
  isFlash: boolean;
}

interface ValuedAttempt {
  v: number;
  category: Category;
  isFlash: boolean;
}

function sigmoid(z: number): number {
  const clamped = Math.max(-40, Math.min(40, z));
  return 1 / (1 + Math.exp(-clamped));
}

/**
 * Infers easiest-to-hardest order for opaque / color grades without numeric prefixes by
 * combining within-session first-appearance precedence and empirical outcome hardness.
 */
function inferOpaqueGradeOrder(records: readonly ScaleAttemptRecord[]): {
  ordered: string[];
  ranks: Map<string, number>;
} {
  const gradeSet = new Set<string>();
  const bySession = new Map<string, string[]>();
  const stats = new Map<string, { f: number; s: number; x: number; w: number; n: number }>();

  for (const r of records) {
    gradeSet.add(r.grade);
    let seq = bySession.get(r.sessionId);
    if (!seq) {
      seq = [];
      bySession.set(r.sessionId, seq);
    }
    if (!seq.includes(r.grade)) seq.push(r.grade);

    let st = stats.get(r.grade);
    if (!st) {
      st = { f: 0, s: 0, x: 0, w: 0, n: 0 };
      stats.set(r.grade, st);
    }
    if (r.isFlash) st.f++;
    else if (r.category === 'success') st.s++;
    else if (r.category === 'failure') st.x++;
    else st.w++;
    st.n++;
  }

  const grades = [...gradeSet];
  if (grades.length <= 1) {
    return { ordered: grades, ranks: new Map(grades.map((g, i) => [g, i])) };
  }

  const orderVotes = new Map<string, Map<string, number>>();
  const addVote = (a: string, b: string, delta: number) => {
    let row = orderVotes.get(a);
    if (!row) {
      row = new Map();
      orderVotes.set(a, row);
    }
    row.set(b, (row.get(b) ?? 0) + delta);
  };

  for (const seq of bySession.values()) {
    for (let i = 0; i < seq.length; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        addVote(seq[i], seq[j], 1);
        addVote(seq[j], seq[i], -1);
      }
    }
  }

  const hardness = new Map<string, number>();
  for (const g of grades) {
    const st = stats.get(g)!;
    hardness.set(g, (0.5 * st.s + 1.0 * st.x + 0.9 * st.w + 0.35) / (st.n + 1));
  }

  const scores = new Map<string, number>();
  for (const g of grades) {
    const hg = hardness.get(g)!;
    const ng = stats.get(g)!.n;
    let score = 0;
    for (const o of grades) {
      if (o === g) continue;
      const ord = orderVotes.get(o)?.get(g) ?? 0;
      const ho = hardness.get(o)!;
      const no = stats.get(o)!.n;
      const hardVote = (hg - ho) * Math.sqrt(Math.min(no, ng, 6)) * 1.2;
      score += Math.tanh(ord + hardVote);
    }
    scores.set(g, score);
  }

  const ordered = [...grades].sort((a, b) => {
    const ds = scores.get(a)! - scores.get(b)!;
    if (Math.abs(ds) > 1e-12) return ds;
    const dh = hardness.get(a)! - hardness.get(b)!;
    if (Math.abs(dh) > 1e-12) return dh;
    return compareGrades(a, b);
  });

  return { ordered, ranks: new Map(ordered.map((g, i) => [g, i])) };
}

/** MAP logistic regression via Newton-Raphson with L2 prior weight toward `prior`. */
function fitMapLogistic(
  samples: readonly { delta: number; y: number }[],
  prior: LogisticCurve,
  priorWeight = 0.5,
): LogisticCurve {
  let a = prior.a;
  let b = prior.b;
  for (let iter = 0; iter < 25; iter++) {
    let ga = -priorWeight * (a - prior.a);
    let gb = -priorWeight * (b - prior.b);
    let haa = priorWeight;
    let hab = 0;
    let hbb = priorWeight;
    for (const { delta, y } of samples) {
      const p = sigmoid(a + b * delta);
      const err = y - p;
      const w = p * (1 - p);
      ga += err;
      gb += err * delta;
      haa += w;
      hab += w * delta;
      hbb += w * delta * delta;
    }
    const det = haa * hbb - hab * hab;
    if (det <= 1e-12) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-7) break;
  }
  return { a, b: Math.min(-0.2, b) };
}

/**
 * Estimates scalar `M_L` over `[lo, hi]` by maximizing regularized log-likelihood of observed
 * outcomes under `curves`, regularized toward `mPrior` with penalty `lambda * (M - mPrior)^2`.
 */
function calibrateM(
  attempts: readonly ValuedAttempt[],
  curves: ActivityOutcomeCurves,
  lo: number,
  hi: number,
  mPrior: number,
  lambda: number,
): number {
  if (hi <= lo) return lo;

  const objective = (m: number): number => {
    let sum = -lambda * (m - mPrior) * (m - mPrior);
    for (const a of attempts) {
      const delta = a.v - m;
      const ps = sigmoid(curves.send.a + curves.send.b * delta);
      const pf = sigmoid(curves.flash.a + curves.flash.b * delta);
      if (a.isFlash) {
        sum += Math.log(Math.max(0.001, pf));
      } else if (a.category === 'success') {
        sum += Math.log(Math.max(0.001, ps - pf));
      } else if (a.category === 'failure') {
        sum += Math.log(Math.max(0.001, 1 - ps));
      } else {
        sum += 0.25 * Math.log(Math.max(0.001, 1 - ps));
      }
    }
    return sum;
  };

  const step = 0.05;
  let bestM = lo;
  let bestVal = objective(lo);
  for (let m = lo + step; m <= hi + 1e-9; m += step) {
    const clamped = Math.min(hi, m);
    const val = objective(clamped);
    if (val > bestVal) {
      bestVal = val;
      bestM = clamped;
    }
  }

  let a = Math.max(lo, bestM - step);
  let b = Math.min(hi, bestM + step);
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = objective(c);
  let fd = objective(d);
  for (let i = 0; i < 24; i++) {
    if (fc > fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = objective(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = objective(d);
    }
  }
  return (a + b) / 2;
}

function dominantFamily(records: readonly ScaleAttemptRecord[]): ParsedGrade['family'] | null {
  if (records.length === 0) return null;
  const counts = new Map<ParsedGrade['family'], number>();
  for (const r of records) {
    const p = parseGradeValue(r.grade);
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
  return best !== null && bestCount * 2 >= records.length ? best : null;
}

function detectStandardSystem(
  family: ParsedGrade['family'] | null,
  grades: readonly string[],
): StandardSystem | null {
  if (family === 'v' || family === 'french' || family === 'yds') return family;
  if (family === 'numeric') {
    for (const g of grades) {
      if (UIAA_MARKED_GRADE.test(g.trim())) return 'uiaa';
    }
  }
  return null;
}

function median(values: readonly number[]): number | null {
  if (values.length < 3) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Builds the calibrated cross-gym grade baseline per `(activity, location)` (and globally for
 * `kilter`):
 * 1. Parses grades (including numbered-color prefixes) and infers order for opaque color scales.
 * 2. Detects 12-week benchmark scales (`>= 2` sessions, `>= 3` fails, `>= 1` send).
 * 3. Fits per-activity MAP logistic outcome curves (falling back to universal climbing priors).
 * 4. Calibrates non-benchmark scales via regularized log-likelihood (with shared standard-system
 *    priors for V, French, YDS, and UIAA).
 * 5. Ages old unvisited scales (> 12 weeks) by contemporaneous same-activity benchmark progression.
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
    key: string;
    activity: string;
    records: ScaleAttemptRecord[];
    recentRecords: ScaleAttemptRecord[];
    lastVisitMs: number;
  }
  const buckets = new Map<string, Bucket>();

  // Sort sessions chronologically so gradeLabels naturally prefers the latest observed spelling.
  const chrono = [...sessions].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (const s of chrono) {
    const sMs = Date.parse(s.startedAt);
    const recent = sMs >= cutoffMs;
    for (const a of s.attempts) {
      const grade = getField(a, 'grade');
      if (!grade) continue;
      const key = scaleKey(a.activity, s.location);
      let b = buckets.get(key);
      if (!b) {
        b = { key, activity: a.activity, records: [], recentRecords: [], lastVisitMs: -Infinity };
        buckets.set(key, b);
      }
      const rec: ScaleAttemptRecord = {
        sessionId: s.id,
        sessionMs: sMs,
        grade,
        category: outcomeCategory(a.outcome, cfg),
        isFlash: a.outcome === 'flash' || a.outcome === 'onsight',
      };
      b.records.push(rec);
      if (recent) b.recentRecords.push(rec);
      if (sMs > b.lastVisitMs) b.lastVisitMs = sMs;
    }
  }

  interface WorkingScale {
    key: string;
    activity: string;
    family: ParsedGrade['family'] | null;
    standardSystem: StandardSystem | null;
    ranks: Map<string, number>;
    orderedGrades: string[];
    gradeLabels: Map<number, string>;
    hasRecent: boolean;
    lastVisitMs: number;
    allValued: (ValuedAttempt & { sessionMs: number })[];
    activeValued: ValuedAttempt[];
    maxSent: number;
    isBenchmark: boolean;
    activeFails: number;
    m: number;
  }

  const working = new Map<string, WorkingScale>();

  for (const b of buckets.values()) {
    const activePool = b.recentRecords.length > 0 ? b.recentRecords : b.records;
    const family = dominantFamily(activePool) ?? dominantFamily(b.records);

    let orderedGrades: string[];
    let ranks: Map<string, number>;
    if (family === null) {
      const inferred = inferOpaqueGradeOrder(b.records);
      orderedGrades = inferred.ordered;
      ranks = inferred.ranks;
    } else {
      orderedGrades = [...new Set(b.records.map((r) => r.grade))].sort(compareGrades);
      ranks = new Map(orderedGrades.map((g, i) => [g, i]));
    }

    const standardSystem = detectStandardSystem(family, orderedGrades);
    const gradeLabels = new Map<number, string>();
    const toValue = (grade: string): number | null => {
      if (family !== null) {
        const p = parseGradeValue(grade);
        return p && p.family === family ? p.value : null;
      }
      return ranks.get(grade) ?? null;
    };

    const allValued: (ValuedAttempt & { sessionMs: number })[] = [];
    for (const r of b.records) {
      const v = toValue(r.grade);
      if (v === null) continue;
      gradeLabels.set(v, r.grade);
      allValued.push({ v, category: r.category, isFlash: r.isFlash, sessionMs: r.sessionMs });
    }

    const activeValued: ValuedAttempt[] = [];
    const activeSessionIds = new Set<string>();
    let activeFails = 0;
    let activeSends = 0;
    let maxActiveSent = -Infinity;
    for (const r of activePool) {
      const v = toValue(r.grade);
      if (v === null) continue;
      activeValued.push({ v, category: r.category, isFlash: r.isFlash });
      activeSessionIds.add(r.sessionId);
      if (r.category === 'failure') activeFails++;
      if (r.category === 'success') {
        activeSends++;
        if (v > maxActiveSent) maxActiveSent = v;
      }
    }

    let maxSent = maxActiveSent;
    if (!Number.isFinite(maxSent)) {
      for (const a of allValued) {
        if (a.category === 'success' && a.v > maxSent) maxSent = a.v;
      }
    }
    if (!Number.isFinite(maxSent)) {
      for (const a of activeValued) {
        if (a.v > maxSent) maxSent = a.v;
      }
    }
    if (!Number.isFinite(maxSent)) maxSent = 0;

    const isBenchmark = activeSessionIds.size >= 2 && activeFails >= 3 && activeSends >= 1;

    working.set(b.key, {
      key: b.key,
      activity: b.activity,
      family,
      standardSystem,
      ranks,
      orderedGrades,
      gradeLabels,
      hasRecent: b.recentRecords.length > 0,
      lastVisitMs: b.lastVisitMs,
      allValued,
      activeValued,
      maxSent,
      isBenchmark,
      activeFails,
      m: maxSent,
    });
  }

  // Step 3: Fit per-activity MAP logistic outcome curves from benchmark scales.
  const curves = new Map<string, ActivityOutcomeCurves>();
  const activities = new Set<string>();
  for (const w of working.values()) activities.add(w.activity);

  for (const activity of activities) {
    const prior = defaultCurves(activity);
    const sendSamples: { delta: number; y: number }[] = [];
    const flashSamples: { delta: number; y: number }[] = [];
    let failCount = 0;

    for (const w of working.values()) {
      if (w.activity !== activity || !w.isBenchmark) continue;
      for (const a of w.activeValued) {
        if (a.category === 'work') continue;
        const delta = a.v - w.maxSent;
        if (a.category === 'failure') failCount++;
        sendSamples.push({ delta, y: a.category === 'success' ? 1 : 0 });
        flashSamples.push({ delta, y: a.isFlash ? 1 : 0 });
      }
    }

    if (sendSamples.length >= 15 && failCount >= 5) {
      curves.set(activity, {
        send: fitMapLogistic(sendSamples, prior.send, 0.5),
        flash: fitMapLogistic(flashSamples, prior.flash, 0.5),
      });
    } else {
      curves.set(activity, prior);
    }
  }

  // Step 4a: Compute shared standard-system anchors (`(activity, standardSystem)`).
  const stdGroups = new Map<string, WorkingScale[]>();
  for (const w of working.values()) {
    if (!w.standardSystem) continue;
    const gKey = `${w.activity}\0${w.standardSystem}`;
    let group = stdGroups.get(gKey);
    if (!group) {
      group = [];
      stdGroups.set(gKey, group);
    }
    group.push(w);
  }

  const sharedAnchor = new Map<string, number>();
  for (const [gKey, group] of stdGroups.entries()) {
    const benchmarks = group.filter((w) => w.isBenchmark);
    const recentBenchmarks = benchmarks.filter((w) => w.hasRecent);
    const benchPool = recentBenchmarks.length > 0 ? recentBenchmarks : benchmarks;
    if (benchPool.length > 0) {
      const avg = benchPool.reduce((sum, w) => sum + w.m, 0) / benchPool.length;
      sharedAnchor.set(gKey, avg);
    } else if (group.length >= 2) {
      const activity = group[0].activity;
      const actCurves = curves.get(activity) ?? defaultCurves(activity);
      const pooled: ValuedAttempt[] = [];
      let pooledMaxSent = -Infinity;
      let pooledFails = 0;
      for (const w of group) {
        for (const a of w.activeValued) {
          pooled.push(a);
          if (a.category === 'failure') pooledFails++;
          if (a.category === 'success' && a.v > pooledMaxSent) pooledMaxSent = a.v;
        }
      }
      if (!Number.isFinite(pooledMaxSent)) {
        pooledMaxSent = Math.max(...group.map((w) => w.maxSent));
      }
      const maxShift = activity === 'route' ? 1.5 : 3.0;
      const lambda = pooledFails > 0 ? 0.15 : 1.0;
      sharedAnchor.set(
        gKey,
        calibrateM(
          pooled,
          actCurves,
          pooledMaxSent,
          pooledMaxSent + maxShift,
          pooledMaxSent,
          lambda,
        ),
      );
    }
  }

  // Step 4b: Calibrate every non-benchmark scale `M_L`.
  for (const w of working.values()) {
    if (w.isBenchmark) continue;
    const actCurves = curves.get(w.activity) ?? defaultCurves(w.activity);
    const maxShift = w.activity === 'route' ? 1.5 : 3.0;
    const gKey = w.standardSystem ? `${w.activity}\0${w.standardSystem}` : null;
    const shared = gKey ? sharedAnchor.get(gKey) : undefined;
    const mPrior = shared !== undefined ? Math.max(w.maxSent, shared) : w.maxSent;
    const lambda = w.activeFails > 0 ? 0.15 : shared !== undefined ? 4.0 : 1.0;
    const hi = Math.max(w.maxSent, mPrior) + maxShift;
    w.m = calibrateM(w.activeValued, actCurves, w.maxSent, hi, mPrior, lambda);
  }

  // Step 5: Age old unvisited scales (> 12 weeks) via contemporaneous benchmark progression.
  const recentBenchmarksByActivity = new Map<string, WorkingScale[]>();
  for (const w of working.values()) {
    if (!w.isBenchmark || !w.hasRecent) continue;
    let list = recentBenchmarksByActivity.get(w.activity);
    if (!list) {
      list = [];
      recentBenchmarksByActivity.set(w.activity, list);
    }
    list.push(w);
  }

  for (const w of working.values()) {
    if (w.hasRecent) continue;
    const candidates = recentBenchmarksByActivity.get(w.activity);
    if (!candidates || candidates.length === 0) continue;

    const winStart = w.lastVisitMs - BASELINE_DAYS * DAY_MS;
    const winEnd = w.lastVisitMs + AGING_GRACE_DAYS * DAY_MS;
    const progressions: number[] = [];

    for (const b of candidates) {
      let maxAtVisit = -Infinity;
      for (const a of b.allValued) {
        if (a.category === 'success' && a.sessionMs >= winStart && a.sessionMs <= winEnd) {
          if (a.v > maxAtVisit) maxAtVisit = a.v;
        }
      }
      if (Number.isFinite(maxAtVisit)) {
        progressions.push(Math.max(0, b.m - maxAtVisit));
      }
    }

    if (progressions.length > 0) {
      const avgProg = progressions.reduce((sum, p) => sum + p, 0) / progressions.length;
      w.m += avgProg;
    }
  }

  const scales = new Map<string, ScaleBaseline>();
  for (const w of working.values()) {
    scales.set(w.key, {
      family: w.family,
      standardSystem: w.standardSystem,
      maxValue: w.family !== null ? w.m : 0,
      ranks: w.ranks,
      orderedGrades: w.orderedGrades,
      maxRank: w.family === null ? w.m : 0,
      isBenchmark: w.isBenchmark,
      gradeLabels: w.gradeLabels,
    });
  }

  const base: GradeBaseline = {
    scales,
    curves,
    recentMedianLoad: null,
    recentMedianVolume: null,
  };

  // Compute recent 8-week median Load and Volume for the Home baseline reference lines.
  const medianCutoffMs = latestMs - MEDIAN_WINDOW_DAYS * DAY_MS;
  const recentNonEmpty = sessions.filter(
    (s) => s.attempts.length > 0 && Date.parse(s.startedAt) >= medianCutoffMs,
  );
  const recentLoads: number[] = [];
  const recentVolumes: number[] = [];
  for (const s of recentNonEmpty) {
    const m = computeSessionMetrics(s, base, cfg);
    recentLoads.push(m.load);
    recentVolumes.push(m.volume);
  }
  const medLoad = median(recentLoads);
  const medVolume = median(recentVolumes);
  base.recentMedianLoad = medLoad !== null ? round1(medLoad) : null;
  base.recentMedianVolume = medVolume !== null ? round1(medVolume) : null;

  return base;
}

/** Calibrated relative grade `Δ = v(g) - M_L` for a grade in a given scale, or `null` if unmapped. */
export function scaleGradeDelta(grade: string, scale: ScaleBaseline): number | null {
  if (scale.family !== null) {
    const parsed = parseGradeValue(grade);
    if (parsed && parsed.family === scale.family) return parsed.value - scale.maxValue;
    return null;
  }
  const rank = scale.ranks.get(grade);
  return rank !== undefined ? rank - scale.maxRank : null;
}

export function gradeDelta(attempt: Attempt, location: string, baseline: GradeBaseline): number {
  const grade = getField(attempt, 'grade');
  if (!grade) return 0;
  const scale = baseline.scales.get(scaleKey(attempt.activity, location));
  if (!scale) return 0;
  return scaleGradeDelta(grade, scale) ?? 0;
}

/**
 * Exponential grade weight relative to current recent max:
 * `0` (at max) -> `1.0`, `-1` -> `0.5`, `-2` -> `0.25`, `-3` -> `0.125`;
 * projecting above max scales up smoothly to `MAX_GRADE_FACTOR` (`1.5`).
 */
export function gradeFactor(delta: number): number {
  return Math.min(MAX_GRADE_FACTOR, Math.pow(2, delta));
}

/** Maps calibrated relative grade `Δ = v(g) - M_L` to its training intensity zone. */
export function intensityZone(delta: number): IntensityZone {
  if (delta <= -1.75) return 'easy';
  if (delta <= -0.5) return 'capacity';
  if (delta <= 0.25) return 'strength';
  return 'project';
}

/** Classifies a session's primary intensity mode for coloring Home dots & summaries. */
export function sessionMode(
  difficultyPct: number,
  peakDifficultyPct: number,
  sendPct: number,
): IntensityZone {
  if ((sendPct < 20 && peakDifficultyPct >= 100) || difficultyPct > 105) return 'project';
  if (difficultyPct >= 65) return 'strength';
  if (difficultyPct >= 30) return 'capacity';
  return 'easy';
}

export interface AttemptEffort {
  /** Contribution to session Load (activity-weighted exponential grade work). */
  load: number;
  /** Uncoupled boulder-equivalent Volume (`w(activity) * o(outcome)`). */
  volume: number;
  /** Grade-level difficulty (`1.0` = current max, `0.5` = 1 grade below, `> 1.0` = projecting). */
  difficulty: number;
  /** Calibrated relative grade `Δ = v(g) - M_L`. */
  delta: number;
  /** Intensity zone from calibrated `Δ`. */
  zone: IntensityZone;
}

/**
 * Computes an attempt's Load, Volume, Difficulty, Δ, and Intensity Zone relative to the
 * calibrated baseline:
 * - `onsight`/`flash`/`send`: `1.0 × w` volume, `1.0 × w × g(Δ)` load, full `g(Δ)` difficulty;
 * - `fail`: `0.8 × w` volume, `0.8 × w × g(Δ)` load, full `g(Δ)` difficulty;
 * - `working` with tags (crux work): `0.5 × w` volume, `0.5 × w × g(Δ)` load, full `g(Δ)` difficulty;
 * - `working` without tags (rehearsal): `0.25 × w` volume, `0.25 × w × g(Δ)` load, `0.25 × g(Δ)` difficulty.
 */
export function attemptEffort(
  attempt: Attempt,
  location: string,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): AttemptEffort {
  const delta = gradeDelta(attempt, location, baseline);
  const g = gradeFactor(delta);
  const zone = intensityZone(delta);
  const w = attemptWeight(attempt.activity);
  const cat = outcomeCategory(attempt.outcome, cfg);
  if (cat === 'success') {
    return { load: w * g, volume: w, difficulty: g, delta, zone };
  }
  if (cat === 'failure') {
    return { load: w * 0.8 * g, volume: w * 0.8, difficulty: g, delta, zone };
  }
  const hasTags = Array.isArray(attempt.tags) && attempt.tags.length > 0;
  if (hasTags) {
    return { load: w * 0.5 * g, volume: w * 0.5, difficulty: g, delta, zone };
  }
  return { load: w * 0.25 * g, volume: w * 0.25, difficulty: 0.25 * g, delta, zone };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface ZoneVolume {
  easy: number;
  capacity: number;
  strength: number;
  project: number;
}

export function emptyZoneVolume(): ZoneVolume {
  return { easy: 0, capacity: 0, strength: 0, project: 0 };
}

export interface SessionMetrics {
  load: number;
  volume: number;
  difficultyPct: number;
  peakDifficultyPct: number;
  zones: ZoneVolume;
}

function computeSessionMetrics(
  session: Session,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): SessionMetrics {
  if (session.attempts.length === 0) {
    return {
      load: 0,
      volume: 0,
      difficultyPct: 0,
      peakDifficultyPct: 0,
      zones: emptyZoneVolume(),
    };
  }
  let totalLoad = 0;
  let totalVolume = 0;
  let weightedDifficulty = 0;
  const zones = emptyZoneVolume();
  const difficulties: number[] = [];

  for (const a of session.attempts) {
    const e = attemptEffort(a, session.location, baseline, cfg);
    totalLoad += e.load;
    totalVolume += e.volume;
    weightedDifficulty += e.load * e.difficulty;
    zones[e.zone] += e.volume;
    difficulties.push(e.difficulty);
  }

  const difficulty = totalLoad > 0 ? weightedDifficulty / totalLoad : 0;
  difficulties.sort((a, b) => b - a);
  const topK = Math.max(1, Math.ceil(difficulties.length * 0.25));
  let peakSum = 0;
  for (let i = 0; i < topK; i++) peakSum += difficulties[i];
  const peakDifficulty = peakSum / topK;

  return {
    load: round1(totalLoad),
    volume: round1(totalVolume),
    difficultyPct: Math.round(difficulty * 100),
    peakDifficultyPct: Math.round(peakDifficulty * 100),
    zones: {
      easy: round1(zones.easy),
      capacity: round1(zones.capacity),
      strength: round1(zones.strength),
      project: round1(zones.project),
    },
  };
}

export function computeSessionLoad(
  session: Session,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): { load: number; difficultyPct: number } {
  const { load, difficultyPct } = computeSessionMetrics(session, baseline, cfg);
  return { load, difficultyPct };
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
  zone?: IntensityZone;
}

export interface ActivityGradeSpread {
  activity: string;
  grades: GradeSpreadItem[];
}

/**
 * Per-activity `sent/tries` breakdown per grade, ordered by config activity order and natural
 * grade order (reusing inferred color grade order & zones when `baseline` and `location` are
 * provided).
 */
export function computeGradeSpread(
  attempts: readonly Attempt[],
  cfg: AppConfig = config,
  baseline?: GradeBaseline,
  location?: string,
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
    const scale =
      baseline && location !== undefined
        ? baseline.scales.get(scaleKey(activity, location))
        : undefined;

    const sortGrades = (ga: string, gb: string): number => {
      if (scale && scale.family === null) {
        const ra = scale.ranks.get(ga);
        const rb = scale.ranks.get(gb);
        if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
      }
      return compareGrades(ga, gb);
    };

    const grades = [...byActivity.get(activity)!.entries()]
      .sort(([ga], [gb]) => sortGrades(ga, gb))
      .map(([grade, stats]) => {
        const item: GradeSpreadItem = { grade, ...stats };
        if (scale) {
          const delta = scaleGradeDelta(grade, scale);
          if (delta !== null) item.zone = intensityZone(delta);
        }
        return item;
      });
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
  /** Uncoupled boulder-equivalent Volume (`∑ w(activity) * o(outcome)`). */
  volume: number;
  /** Load-weighted mean grade difficulty as % of current recent max (`100` = at max). */
  difficultyPct: number;
  /** Mean effective difficulty (% max) of the top 25% hardest attempts. */
  peakDifficultyPct: number;
  /** Boulder-equivalent volume split across the 4 intensity zones. */
  zones: ZoneVolume;
  /** Percentage of attempts sent (`onsight`/`flash`/`send`), 0..100. */
  sendPct: number;
  /** True when projecting (`sendPct < 20` and `peakDifficultyPct >= 100`). */
  isProjecting: boolean;
  /** Dominant session intensity mode (`easy` / `capacity` / `strength` / `project`). */
  mode: IntensityZone;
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
  const { load, volume, difficultyPct, peakDifficultyPct, zones } = computeSessionMetrics(
    session,
    base,
    cfg,
  );
  const mix = computeOutcomeMix(session.attempts);
  const sendPct = mix.total > 0 ? Math.round(((mix.flash + mix.send) / mix.total) * 100) : 0;
  const isProjecting = mix.total > 0 && sendPct < 20 && peakDifficultyPct >= 100;
  const mode = sessionMode(difficultyPct, peakDifficultyPct, sendPct);
  return {
    tries: session.attempts.length,
    load,
    volume,
    difficultyPct,
    peakDifficultyPct,
    zones,
    sendPct,
    isProjecting,
    mode,
    durationMinutes: sessionDurationMinutes(session),
    mix,
    gradeSpread: computeGradeSpread(session.attempts, cfg, base, session.location),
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
  volume: number;
  difficultyPct: number;
  peakDifficultyPct: number;
  zones: ZoneVolume;
  sendPct: number;
  isProjecting: boolean;
  mode: IntensityZone;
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
  maxVolume: number;
  maxDifficultyPct: number;
  recentMedianLoad: number | null;
  recentMedianVolume: number | null;
  windowZones: ZoneVolume;
  ticks: TimelineTick[];
  tags: TagCount[];
}

/**
 * Computes aligned Intensity (`% max`, mean + peak) and Zone-Stacked Volume (plus Load)
 * timeline points over real calendar time for the selected window (`4w`, `8w`, or `all`),
 * anchored to the calibrated current max across all sessions.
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
  const windowZones = emptyZoneVolume();
  let maxLoad = baseline.recentMedianLoad ?? 0;
  let maxVolume = baseline.recentMedianVolume ?? 0;
  let peakDifficulty = 100;

  const points: TimelinePoint[] = inWindow.map((s) => {
    const stats = computeSessionStats(s, baseline, cfg);
    const ts = Date.parse(s.startedAt);
    windowAttempts.push(...s.attempts);
    windowZones.easy += stats.zones.easy;
    windowZones.capacity += stats.zones.capacity;
    windowZones.strength += stats.zones.strength;
    windowZones.project += stats.zones.project;
    if (stats.load > maxLoad) maxLoad = stats.load;
    if (stats.volume > maxVolume) maxVolume = stats.volume;
    if (stats.difficultyPct > peakDifficulty) peakDifficulty = stats.difficultyPct;
    if (stats.peakDifficultyPct > peakDifficulty) peakDifficulty = stats.peakDifficultyPct;
    return {
      sessionId: s.id,
      timestamp: ts,
      x: Math.max(0, Math.min(1, (ts - startMs) / span)),
      dateLabel: formatDay(s.startedAt),
      location: s.location,
      load: stats.load,
      volume: stats.volume,
      difficultyPct: stats.difficultyPct,
      peakDifficultyPct: stats.peakDifficultyPct,
      zones: stats.zones,
      sendPct: stats.sendPct,
      isProjecting: stats.isProjecting,
      mode: stats.mode,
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
    maxVolume,
    maxDifficultyPct,
    recentMedianLoad: baseline.recentMedianLoad,
    recentMedianVolume: baseline.recentMedianVolume,
    windowZones: {
      easy: round1(windowZones.easy),
      capacity: round1(windowZones.capacity),
      strength: round1(windowZones.strength),
      project: round1(windowZones.project),
    },
    ticks,
    tags: topTags(windowAttempts, 6),
  };
}

/** Rounds zone shares to integer percentages that sum cleanly to 100. */
export function zonePercentages(zones: ZoneVolume): Record<IntensityZone, number> {
  const total = zones.easy + zones.capacity + zones.strength + zones.project;
  if (total <= 0) return { easy: 0, capacity: 0, strength: 0, project: 0 };
  const exact = INTENSITY_ZONES.map((z) => {
    const raw = (zones[z] / total) * 100;
    const floor = Math.floor(raw);
    return { z, floor, frac: raw - floor };
  });
  const rem = 100 - exact.reduce((sum, e) => sum + e.floor, 0);
  const byFrac = [...exact].sort((a, b) => b.frac - a.frac);
  const result = { easy: 0, capacity: 0, strength: 0, project: 0 };
  for (const e of exact) result[e.z] = e.floor;
  for (let i = 0; i < rem && i < byFrac.length; i++) result[byFrac[i].z]++;
  return result;
}

export interface BlockTarget {
  zone: IntensityZone;
  label: string;
  peakMin: number;
  peakMax: number;
  volMin: number;
  volMax: number;
}

/** 2D Session Compass target boxes (`Peak % max` × `Volume`). */
export const BLOCK_TARGETS: readonly BlockTarget[] = [
  { zone: 'easy', label: 'Deload', peakMin: 0, peakMax: 35, volMin: 0, volMax: 15 },
  { zone: 'capacity', label: 'Capacity', peakMin: 25, peakMax: 70, volMin: 20, volMax: 38 },
  { zone: 'strength', label: 'Strength', peakMin: 70, peakMax: 108, volMin: 14, volMax: 28 },
  { zone: 'project', label: 'Project', peakMin: 108, peakMax: 145, volMin: 8, volMax: 20 },
];

export interface CompassPoint {
  attemptCount: number;
  peakDifficultyPct: number;
  volume: number;
}

/**
 * Computes cumulative `(peakDifficultyPct, volume)` checkpoints across a session so the 2D
 * Live Session Compass can draw the session's progression trail up to its current state.
 */
export function computeSessionTrail(
  session: Session,
  baseline: GradeBaseline,
  cfg: AppConfig = config,
): CompassPoint[] {
  const n = session.attempts.length;
  if (n === 0) return [];

  const checkpoints: number[] = [];
  if (n <= 4) {
    for (let i = 1; i <= n; i++) checkpoints.push(i);
  } else {
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      const idx = Math.max(1, Math.min(n, Math.round(n * frac)));
      if (checkpoints[checkpoints.length - 1] !== idx) checkpoints.push(idx);
    }
  }

  const efforts = session.attempts.map((a) => attemptEffort(a, session.location, baseline, cfg));
  const trail: CompassPoint[] = [];
  let runningVol = 0;
  const seenDiffs: number[] = [];
  let cpIdx = 0;

  for (let i = 0; i < n; i++) {
    runningVol += efforts[i].volume;
    seenDiffs.push(efforts[i].difficulty);
    if (i + 1 === checkpoints[cpIdx]) {
      const sorted = [...seenDiffs].sort((a, b) => b - a);
      const topK = Math.max(1, Math.ceil(sorted.length * 0.25));
      let sum = 0;
      for (let j = 0; j < topK; j++) sum += sorted[j];
      trail.push({
        attemptCount: i + 1,
        peakDifficultyPct: Math.round((sum / topK) * 100),
        volume: round1(runningVol),
      });
      cpIdx++;
    }
  }
  return trail;
}

const FRENCH_SUB_LABELS = ['a', 'a+', 'b', 'b+', 'c', 'c+'] as const;
const YDS_SUB_LABELS = ['a', 'b', 'c', 'd'] as const;

function formatUiaa(v: number): string {
  const thirds = Math.max(3, Math.round(v * 3));
  const base = Math.round(thirds / 3);
  const rem = thirds - base * 3;
  return rem < 0 ? `${base}-` : rem > 0 ? `${base}+` : `${base}`;
}

function formatFrench(v: number): string {
  const idx = Math.max(18, Math.round(v * 2)); // floor at 3a (idx 18 -> 3a)
  const num = Math.floor(idx / 6);
  const sub = FRENCH_SUB_LABELS[idx % 6];
  return `${num}${sub}`;
}

function formatYds(v: number): string {
  if (v < 9.875) return `5.${Math.max(4, Math.round(v))}`;
  const q = Math.round(v * 4);
  const num = Math.floor(q / 4);
  return `5.${num}${YDS_SUB_LABELS[q % 4]}`;
}

function formatRangeLabel(lo: string, hi: string): string {
  return lo === hi ? lo : `${lo}–${hi}`;
}

function formatAtLeast(label: string): string {
  return /[+-]$/.test(label) ? `≥ ${label}` : `${label}+`;
}

/**
 * Formats calibrated gym-native grade badges for each of the 4 training zones (`easy` /
 * `capacity` / `strength` / `project`) directly from a scale's calibrated `M_L`.
 */
export function computeCalibratedGradeGuide(scale: ScaleBaseline): Record<IntensityZone, string> {
  if (scale.family === null) {
    const byZone: Record<IntensityZone, string[]> = {
      easy: [],
      capacity: [],
      strength: [],
      project: [],
    };
    for (const g of scale.orderedGrades) {
      const r = scale.ranks.get(g);
      if (r === undefined) continue;
      byZone[intensityZone(r - scale.maxRank)].push(g);
    }
    const fmtList = (list: readonly string[], prefix?: string): string => {
      if (list.length === 0) return '—';
      if (list.length === 1) return prefix ? `${prefix} ${list[0]}` : list[0];
      return `${list[0]}–${list[list.length - 1]}`;
    };
    const hardest = scale.orderedGrades[scale.orderedGrades.length - 1];
    const easiest = scale.orderedGrades[0];
    return {
      easy: byZone.easy.length > 0 ? fmtList(byZone.easy, '≤') : easiest ? `< ${easiest}` : '—',
      capacity: fmtList(byZone.capacity),
      strength: fmtList(byZone.strength),
      project: byZone.project.length > 0 ? fmtList(byZone.project) : hardest ? `> ${hardest}` : '—',
    };
  }

  const m = scale.maxValue;
  if (scale.family === 'v') {
    const upper = scale.orderedGrades.some((g) => /^V/.test(g));
    const pfx = upper ? 'V' : 'v';
    const fmt = (n: number) => `${pfx}${Math.max(0, n)}`;
    const easyHi = Math.max(0, Math.floor(m - 1.75 + 1e-6));
    const capLo = Math.max(0, Math.ceil(m - 1.75 + 1e-6));
    const capHi = Math.max(capLo, Math.floor(m - 0.5 + 1e-6));
    const strLo = Math.ceil(m - 0.5 + 1e-6);
    const strHi = Math.floor(m + 0.25 + 1e-6);
    const strLabel =
      strLo <= strHi ? formatRangeLabel(fmt(strLo), fmt(strHi)) : fmt(Math.max(0, Math.round(m)));
    const projLo = Math.max(1, Math.floor(m + 0.25 + 1e-6) + 1);
    return {
      easy: `≤ ${fmt(easyHi)}`,
      capacity: formatRangeLabel(fmt(capLo), fmt(capHi)),
      strength: strLabel,
      project: `${fmt(projLo)}+`,
    };
  }

  if (scale.family === 'french') {
    const easyHi = Math.floor((m - 1.75) * 2 + 1e-6) / 2;
    const capLo = easyHi + 0.5;
    const capHi = Math.max(capLo, Math.floor((m - 0.5) * 2 + 1e-6) / 2);
    const strLo = capHi + 0.5;
    const strHi = Math.max(strLo, Math.floor((m + 0.25) * 2 + 1e-6) / 2);
    const projLo = strHi + 0.5;
    return {
      easy: `≤ ${formatFrench(easyHi)}`,
      capacity: formatRangeLabel(formatFrench(capLo), formatFrench(capHi)),
      strength: formatRangeLabel(formatFrench(strLo), formatFrench(strHi)),
      project: `≥ ${formatFrench(projLo)}`,
    };
  }

  if (scale.family === 'yds') {
    const snap = (v: number) => (v < 10 ? Math.round(v) : Math.round(v * 4) / 4);
    const easyHi = snap(m - 1.75);
    const capLo = snap(m - 1.5);
    const capHi = snap(m - 0.5);
    const strLo = snap(m - 0.25);
    const strHi = snap(m + 0.25);
    const projLo = snap(m + 0.5);
    return {
      easy: `≤ ${formatYds(easyHi)}`,
      capacity: formatRangeLabel(formatYds(capLo), formatYds(capHi)),
      strength: formatRangeLabel(formatYds(strLo), formatYds(strHi)),
      project: `≥ ${formatYds(projLo)}`,
    };
  }

  if (scale.standardSystem === 'uiaa') {
    const easyHi = Math.floor((m - 1.75) * 3 + 1e-6) / 3;
    const capLo = easyHi + 1 / 3;
    const capHi = Math.max(capLo, Math.floor((m - 0.5) * 3 + 1e-6) / 3);
    const strLo = capHi + 1 / 3;
    const strHi = Math.max(strLo, Math.floor((m + 0.25) * 3 + 1e-6) / 3);
    const projLo = strHi + 1 / 3;
    return {
      easy: `≤ ${formatUiaa(easyHi)}`,
      capacity: formatRangeLabel(formatUiaa(capLo), formatUiaa(capHi)),
      strength: formatRangeLabel(formatUiaa(strLo), formatUiaa(strHi)),
      project: formatAtLeast(formatUiaa(projLo)),
    };
  }

  // Plain integer or numbered-color gym-local numeric circuit
  const fmtInt = (n: number): string => scale.gradeLabels.get(n) ?? String(n);
  const easyHi = Math.max(1, Math.floor(m - 1.75 + 1e-6));
  const capLo = Math.max(1, Math.ceil(m - 1.75 + 1e-6));
  const capHi = Math.floor(m - 0.5 + 1e-6);
  const capLabel =
    capLo <= capHi
      ? formatRangeLabel(fmtInt(capLo), fmtInt(capHi))
      : fmtInt(Math.max(1, Math.round(m - 1)));
  const strLo = Math.ceil(m - 0.5 + 1e-6);
  const strHi = Math.floor(m + 0.25 + 1e-6);
  const strLabel =
    strLo <= strHi
      ? formatRangeLabel(fmtInt(strLo), fmtInt(strHi))
      : fmtInt(Math.max(1, Math.round(m)));
  const projLo = Math.max(1, Math.floor(m + 0.25 + 1e-6) + 1);
  return {
    easy: `≤ ${fmtInt(easyHi)}`,
    capacity: capLabel,
    strength: strLabel,
    project: formatAtLeast(fmtInt(projLo)),
  };
}

export type BlockHintStatus = 'in-zone' | 'on-track' | 'available' | 'passed';

export interface SessionBlockHint {
  zone: IntensityZone;
  label: string;
  gradeBadge: string;
  hint: string;
  status: BlockHintStatus;
}

function formatRemaining(loVol: number, hiVol: number, isRoute: boolean): string {
  if (isRoute) {
    const rLo = Math.max(1, Math.round(loVol / 3));
    const rHi = Math.max(rLo, Math.round(hiVol / 3));
    const unit = rHi === 1 ? 'route' : 'routes';
    return rLo === rHi ? `+${rLo} ${unit}` : `+${rLo}–${rHi} ${unit}`;
  }
  const tLo = Math.max(1, Math.round(loVol));
  const tHi = Math.max(tLo, Math.round(hiVol));
  const unit = tHi === 1 ? 'try' : 'tries';
  return tLo === tHi ? `+${tLo} ${unit}` : `+${tLo}–${tHi} ${unit}`;
}

/**
 * Generates the 4 dynamic `"To finish this session as…"` block hints for an active session,
 * pairing each block with this gym's calibrated grade badge and scaling remaining volume to
 * `routes` (÷ 3) for route sessions.
 */
export function computeSessionBlockHints(
  stats: Pick<SessionStats, 'volume' | 'peakDifficultyPct'>,
  gradeGuide: Record<IntensityZone, string>,
  activity: string,
): SessionBlockHint[] {
  const vol = stats.volume;
  const peak = stats.peakDifficultyPct;
  const isRoute = activity === 'route';
  const unitSingle = isRoute ? 'route' : 'easy';

  // 1. Deload (Peak 0–35%, Vol 0–15)
  let deloadHint: string;
  let deloadStatus: BlockHintStatus;
  if (peak > 35) {
    deloadStatus = 'passed';
    deloadHint = 'Passed (already touched harder grades)';
  } else if (vol > 15) {
    deloadStatus = 'passed';
    deloadHint = 'Passed (volume past deload)';
  } else {
    deloadStatus = 'in-zone';
    const rem = Math.floor((15 - vol) / (isRoute ? 3 : 1));
    deloadHint =
      rem <= 0
        ? 'In zone ✓ · stop soon'
        : vol >= 8
          ? `Stop soon (+${rem} ${isRoute ? (rem === 1 ? 'route' : 'routes') : unitSingle} max)`
          : 'In zone ✓';
  }

  // 2. Capacity (Peak 25–70%, Vol 20–38)
  let capHint: string;
  let capStatus: BlockHintStatus;
  if (peak > 70) {
    capStatus = 'passed';
    capHint = 'High intensity — Strength/Project track';
  } else if (vol > 38) {
    capStatus = 'passed';
    capHint = 'High volume — wrap up soon';
  } else if (vol >= 20 && peak >= 25) {
    capStatus = 'in-zone';
    capHint = 'In zone ✓';
  } else {
    capStatus = peak >= 25 ? 'on-track' : 'available';
    const lo = Math.max(isRoute ? 3 : 1, 20 - vol);
    const hi = Math.max(lo, 30 - vol);
    capHint = `${formatRemaining(lo, hi, isRoute)} on ${gradeGuide.capacity} (keep high send%)`;
  }

  // 3. Strength / Power (Peak 70–108%, Vol 14–28)
  let strHint: string;
  let strStatus: BlockHintStatus;
  if (peak > 108) {
    strStatus = 'passed';
    strHint = 'Peak in Projecting range';
  } else if (vol > 28) {
    strStatus = 'passed';
    strHint = 'High volume — Capacity track';
  } else if (vol >= 14 && peak >= 70) {
    strStatus = 'in-zone';
    strHint = 'In zone ✓';
  } else {
    strStatus = peak >= 70 ? 'on-track' : 'available';
    const lo = Math.max(isRoute ? 3 : 2, 14 - vol);
    const hi = Math.max(lo, 24 - vol);
    strHint = `${formatRemaining(lo, hi, isRoute)} on ${gradeGuide.strength}`;
  }

  // 4. Projecting (Peak 108–145%, Vol 8–20)
  let projHint: string;
  let projStatus: BlockHintStatus;
  if (vol > 20) {
    projStatus = 'passed';
    projHint = 'High volume — save for fresh day';
  } else if (vol >= 8 && peak >= 108) {
    projStatus = 'in-zone';
    projHint = 'In zone ✓';
  } else {
    projStatus = peak >= 108 ? 'on-track' : 'available';
    const lo = Math.max(isRoute ? 3 : 2, 8 - vol);
    const hi = Math.max(lo, 16 - vol);
    projHint =
      peak >= 108
        ? `${formatRemaining(lo, hi, isRoute)} on ${gradeGuide.project}`
        : `Switch to ${gradeGuide.project} now (${formatRemaining(lo, hi, isRoute)} while fresh)`;
  }

  return [
    {
      zone: 'easy',
      label: 'Deload',
      gradeBadge: gradeGuide.easy,
      hint: deloadHint,
      status: deloadStatus,
    },
    {
      zone: 'capacity',
      label: 'Capacity',
      gradeBadge: gradeGuide.capacity,
      hint: capHint,
      status: capStatus,
    },
    {
      zone: 'strength',
      label: 'Strength',
      gradeBadge: gradeGuide.strength,
      hint: strHint,
      status: strStatus,
    },
    {
      zone: 'project',
      label: 'Project',
      gradeBadge: gradeGuide.project,
      hint: projHint,
      status: projStatus,
    },
  ];
}
