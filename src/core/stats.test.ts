import { describe, expect, it } from 'vitest';
import {
  attemptEffort,
  buildGradeBaseline,
  compareGrades,
  computeCalibratedGradeGuide,
  computeGradeSpread,
  computeOutcomeMix,
  computePeriodTimeline,
  computeSessionBlockHints,
  computeSessionStats,
  computeSessionTrail,
  formatDuration,
  gradeFactor,
  intensityZone,
  parseGradeValue,
  scaleKey,
  sessionDurationMinutes,
  topTags,
  zonePercentages,
} from './stats';
import { makeAttempt, makeSession } from './test-helpers';

describe('parseGradeValue, gradeFactor & intensityZone', () => {
  it('parses V-scale, French, UIAA/numeric, YDS, split grades, and numbered-color prefixes', () => {
    expect(parseGradeValue('v5')).toEqual({ family: 'v', value: 5 });
    expect(parseGradeValue('V4+')).toEqual({ family: 'v', value: 4.3 });
    expect(parseGradeValue('6a')).toEqual({ family: 'french', value: 18 });
    expect(parseGradeValue('6b')).toEqual({ family: 'french', value: 19 });
    expect(parseGradeValue('7a')).toEqual({ family: 'french', value: 21 });
    expect(parseGradeValue('6+')).toEqual({ family: 'numeric', value: 6 + 1 / 3 });
    expect(parseGradeValue('7-')).toEqual({ family: 'numeric', value: 7 - 1 / 3 });
    expect(parseGradeValue('7/7+')).toEqual({
      family: 'numeric',
      value: expect.closeTo(7 + 1 / 6, 10),
    });
    expect(parseGradeValue('6+/7-')).toEqual({ family: 'numeric', value: 6.5 });
    expect(parseGradeValue('v4/v5')).toEqual({ family: 'v', value: 4.5 });
    expect(parseGradeValue('5.11a')).toEqual({ family: 'yds', value: 11 });

    // Numbered-color prefixes parse leading number as numeric
    expect(parseGradeValue('7 - grey')).toEqual({ family: 'numeric', value: 7 });
    expect(parseGradeValue('6: brown')).toEqual({ family: 'numeric', value: 6 });
    expect(parseGradeValue('5 (blue)')).toEqual({ family: 'numeric', value: 5 });
    expect(parseGradeValue('7-grey')).toEqual({ family: 'numeric', value: 7 });
    expect(parseGradeValue('7 - grey/black')).toEqual({ family: 'numeric', value: 7 });
    expect(parseGradeValue('6+ - red')).toEqual({ family: 'numeric', value: 6 + 1 / 3 });

    // Opaque color / comp grades return null
    expect(parseGradeValue('blue')).toBeNull();
    expect(parseGradeValue('yellow')).toBeNull();
    expect(parseGradeValue('comp')).toBeNull();
  });

  it('decays exponentially below max, caps projecting at 1.5x, and maps zones cleanly', () => {
    expect(gradeFactor(0)).toBe(1);
    expect(gradeFactor(-1)).toBe(0.5);
    expect(gradeFactor(-2)).toBe(0.25);
    expect(gradeFactor(-3)).toBe(0.125);
    expect(gradeFactor(1)).toBe(1.5);
    expect(gradeFactor(3)).toBe(1.5);

    expect(intensityZone(-2)).toBe('easy');
    expect(intensityZone(-1.75)).toBe('easy');
    expect(intensityZone(-1)).toBe('capacity');
    expect(intensityZone(-0.5)).toBe('capacity');
    expect(intensityZone(0)).toBe('strength');
    expect(intensityZone(0.25)).toBe('strength');
    expect(intensityZone(0.5)).toBe('project');
  });
});

describe('Load, Volume, Difficulty & calibration model', () => {
  const now = new Date('2026-12-27T12:00:00Z');

  it('distinguishes deload, old sessions after improvement, capacity, and strength on a benchmark gym', () => {
    const oldSession = makeSession({
      id: 'old',
      startedAt: '2026-09-15T10:00:00Z',
      location: 'BW Ost',
      attempts: Array.from({ length: 10 }, () => makeAttempt({ grade: '5', outcome: 'send' })),
    });
    const deloadSession = makeSession({
      id: 'deload',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 6 }, () => makeAttempt({ grade: '4', outcome: 'send' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '5', outcome: 'send' })),
      ],
    });
    const capacitySession = makeSession({
      id: 'capacity',
      startedAt: '2026-12-18T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '5', outcome: 'send' })),
        ...Array.from({ length: 14 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
      ],
    });
    const strengthSession = makeSession({
      id: 'strength',
      startedAt: '2026-12-25T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '5', outcome: 'send' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        ...Array.from({ length: 3 }, () => makeAttempt({ grade: '7', outcome: 'send' })),
      ],
    });

    const baseline = buildGradeBaseline(
      [oldSession, deloadSession, capacitySession, strengthSession],
      now,
    );
    const scale = baseline.scales.get(scaleKey('boulder', 'BW Ost'))!;
    // 3 recent sessions, 4 fails, >= 1 send -> benchmark anchored directly at maxSent = 7
    expect(scale.isBenchmark).toBe(true);
    expect(scale.maxValue).toBe(7);
    expect(scale.standardSystem).toBeNull();

    const oldStats = computeSessionStats(oldSession, baseline);
    const deloadStats = computeSessionStats(deloadSession, baseline);
    const capacityStats = computeSessionStats(capacitySession, baseline);
    const strengthStats = computeSessionStats(strengthSession, baseline);

    // Current recent max is 7 -> old 5s and deload look easy
    expect(deloadStats.load).toBe(1.8);
    expect(deloadStats.volume).toBe(10);
    expect(deloadStats.difficultyPct).toBe(20);
    expect(deloadStats.peakDifficultyPct).toBe(25);
    expect(deloadStats.zones).toEqual({ easy: 10, capacity: 0, strength: 0, project: 0 });
    expect(deloadStats.mode).toBe('easy');

    expect(oldStats.load).toBe(2.5);
    expect(oldStats.volume).toBe(10);
    expect(oldStats.difficultyPct).toBe(25);

    // Capacity: tall uncoupled volume (18) in capacity zone, moderate difficulty (47%)
    expect(capacityStats.load).toBe(8);
    expect(capacityStats.volume).toBe(18);
    expect(capacityStats.difficultyPct).toBe(47);
    expect(capacityStats.peakDifficultyPct).toBe(50);
    expect(capacityStats.zones).toEqual({ easy: 4, capacity: 14, strength: 0, project: 0 });
    expect(capacityStats.mode).toBe('capacity');

    // Strength: lower volume (10.2) than capacity, high difficulty (90%) and peak (100%)
    expect(strengthStats.load).toBe(7.2);
    expect(strengthStats.volume).toBe(10.2); // 4 + 4*0.8 + 3
    expect(strengthStats.difficultyPct).toBe(90);
    expect(strengthStats.peakDifficultyPct).toBe(100);
    expect(strengthStats.zones).toEqual({ easy: 4, capacity: 0, strength: 6.2, project: 0 });
    expect(strengthStats.mode).toBe('strength');
    expect(strengthStats.isProjecting).toBe(false);

    // Recent 8w medians computed from the 3 recent sessions
    expect(baseline.recentMedianLoad).toBe(7.2);
    expect(baseline.recentMedianVolume).toBe(10.2);
  });

  it('handles working differently when tagged (crux work) vs untagged (rehearsal)', () => {
    // Benchmark gym so M = 7 exactly
    const s1 = makeSession({
      id: 's1',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const s2 = makeSession({
      id: 's2',
      startedAt: '2026-12-25T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const baseline = buildGradeBaseline([s1, s2], now);

    const untagged = attemptEffort(
      makeAttempt({ grade: '7', outcome: 'working' }),
      'BW Ost',
      baseline,
    );
    const tagged = attemptEffort(
      makeAttempt({ grade: '7', outcome: 'working', tags: ['crimp'] }),
      'BW Ost',
      baseline,
    );

    expect(untagged).toEqual({
      load: 0.25,
      volume: 0.25,
      difficulty: 0.25,
      delta: 0,
      zone: 'strength',
    });
    expect(tagged).toEqual({
      load: 0.5,
      volume: 0.5,
      difficulty: 1,
      delta: 0,
      zone: 'strength',
    });
  });

  it('weights routes 3x boulders for Load and Volume while keeping Difficulty scale-independent', () => {
    const s1 = makeSession({
      id: 'c1',
      startedAt: '2026-12-15T10:00:00Z',
      location: 'Crag Hall',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'fail' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'fail' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'fail' }),
      ],
    });
    const s2 = makeSession({
      id: 'c2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'Crag Hall',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'onsight' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'fail' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'send' }),
      ],
    });
    const probe = makeSession({
      id: 'c3',
      startedAt: '2026-12-26T10:00:00Z',
      location: 'Crag Hall',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'onsight' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'send' }),
      ],
    });
    const baseline = buildGradeBaseline([s1, s2, probe], now);
    const stats = computeSessionStats(probe, baseline);
    expect(stats.load).toBe(4); // 3 (route at max) + 1 (boulder at max)
    expect(stats.volume).toBe(4); // 3 + 1 boulder-equiv tries
    expect(stats.difficultyPct).toBe(100);
    expect(stats.peakDifficultyPct).toBe(100);
  });

  it('calibrates a Seoul-style easy travel gym downward instead of inflating it to 100% max', () => {
    // Home benchmark gym: Munich BW Ost where grade 7 is limit (~15% send rate)
    const bw1 = makeSession({
      id: 'bw1',
      startedAt: '2026-12-01T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '5', outcome: 'flash' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 2 }, () => makeAttempt({ grade: '6', outcome: 'fail' })),
        ...Array.from({ length: 5 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const bw2 = makeSession({
      id: 'bw2',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '5', outcome: 'flash' })),
        ...Array.from({ length: 3 }, () => makeAttempt({ grade: '6', outcome: 'flash' })),
        ...Array.from({ length: 3 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 5 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });

    // 1-visit Seoul travel gym: same plain integer "7", but high send/flash rate (~80% send)
    const seoul = makeSession({
      id: 'seoul',
      startedAt: '2026-12-15T10:00:00Z',
      location: 'Seoul The Climb',
      attempts: [
        ...Array.from({ length: 8 }, () => makeAttempt({ grade: '5', outcome: 'flash' })),
        ...Array.from({ length: 10 }, () => makeAttempt({ grade: '6', outcome: 'flash' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 8 }, () => makeAttempt({ grade: '7', outcome: 'flash' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'send' })),
        ...Array.from({ length: 3 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
      ],
    });

    const baseline = buildGradeBaseline([bw1, bw2, seoul], now);
    const bwScale = baseline.scales.get(scaleKey('boulder', 'BW Ost'))!;
    const seoulScale = baseline.scales.get(scaleKey('boulder', 'Seoul The Climb'))!;

    expect(bwScale.isBenchmark).toBe(true);
    expect(bwScale.maxValue).toBe(7);
    expect(seoulScale.isBenchmark).toBe(false);
    // Seoul's calibrated max M_L shifts significantly above 7 because 7 was cruised/flashed
    expect(seoulScale.maxValue).toBeGreaterThan(7.8);

    const seoulStats = computeSessionStats(seoul, baseline);
    // High uncoupled volume (~36.4 tries), low-mid difficulty (capacity/easy, NOT 100% max!)
    expect(seoulStats.volume).toBe(36.4); // 34 sends + 3*0.8 fails
    expect(seoulStats.difficultyPct).toBeLessThan(50);
    expect(seoulStats.peakDifficultyPct).toBeLessThan(55);
    expect(seoulStats.mode).not.toBe('strength');
    expect(seoulStats.mode).not.toBe('project');
  });

  it('keeps a hard 1st-visit gym anchored near limit and flags projecting sessions', () => {
    const bw1 = makeSession({
      id: 'bw1',
      startedAt: '2026-12-01T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const bw2 = makeSession({
      id: 'bw2',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });

    // Hard 1st-visit gym: sends 1 on grade 6, fails 8 on grade 7
    const hardFirstVisit = makeSession({
      id: 'hard-gym',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'Hard Gym',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '6', outcome: 'fail' }),
        ...Array.from({ length: 8 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
      ],
    });

    const baseline = buildGradeBaseline([bw1, bw2, hardFirstVisit], now);
    const hardScale = baseline.scales.get(scaleKey('boulder', 'Hard Gym'))!;
    expect(hardScale.isBenchmark).toBe(false);
    // Fails keep M_L anchored close to maxSent = 6 (so grade 7 is projecting above max)
    expect(hardScale.maxValue).toBeGreaterThanOrEqual(6);
    expect(hardScale.maxValue).toBeLessThan(6.8);

    const stats = computeSessionStats(hardFirstVisit, baseline);
    expect(stats.difficultyPct).toBeGreaterThan(100);
    expect(stats.peakDifficultyPct).toBeGreaterThanOrEqual(115);
    expect(stats.sendPct).toBe(10); // 1 / 10
    expect(stats.isProjecting).toBe(true);
    expect(stats.mode).toBe('project');
  });

  it('infers pure color grade order without numeric prefixes (even with fluke warmup fails) and reuses it in computeGradeSpread', () => {
    // Alphabetical order would be: black < brown < grey < yellow (completely wrong!).
    // True difficulty order: yellow (easy) < brown < grey < black (hardest).
    const c1 = makeSession({
      id: 'c1',
      startedAt: '2026-12-05T10:00:00Z',
      location: 'Color Gym',
      attempts: [
        // Fluke warmup fail on yellow, followed by easy flashes
        makeAttempt({ grade: 'yellow', outcome: 'fail' }),
        makeAttempt({ grade: 'yellow', outcome: 'flash' }),
        makeAttempt({ grade: 'yellow', outcome: 'flash' }),
        makeAttempt({ grade: 'yellow', outcome: 'flash' }),
        makeAttempt({ grade: 'brown', outcome: 'flash' }),
        makeAttempt({ grade: 'brown', outcome: 'send' }),
        makeAttempt({ grade: 'grey', outcome: 'send' }),
        makeAttempt({ grade: 'grey', outcome: 'fail' }),
        makeAttempt({ grade: 'black', outcome: 'fail' }),
        makeAttempt({ grade: 'black', outcome: 'fail' }),
      ],
    });
    const c2 = makeSession({
      id: 'c2',
      startedAt: '2026-12-18T10:00:00Z',
      location: 'Color Gym',
      attempts: [
        // Skips yellow warmup in session 2
        makeAttempt({ grade: 'brown', outcome: 'flash' }),
        makeAttempt({ grade: 'brown', outcome: 'send' }),
        makeAttempt({ grade: 'grey', outcome: 'send' }),
        makeAttempt({ grade: 'grey', outcome: 'fail' }),
        makeAttempt({ grade: 'black', outcome: 'fail' }),
      ],
    });

    const baseline = buildGradeBaseline([c1, c2], now);
    const scale = baseline.scales.get(scaleKey('boulder', 'Color Gym'))!;
    expect(scale.family).toBeNull();
    expect(scale.standardSystem).toBeNull();
    expect(scale.orderedGrades).toEqual(['yellow', 'brown', 'grey', 'black']);
    expect(scale.isBenchmark).toBe(true);
    expect(scale.maxRank).toBe(2); // grey (rank 2) is maxSent

    // computeGradeSpread with baseline + location reuses inferred color order & assigns zones
    const spread = computeGradeSpread(c1.attempts, undefined, baseline, 'Color Gym');
    expect(spread).toHaveLength(1);
    expect(spread[0].grades.map((g) => g.grade)).toEqual(['yellow', 'brown', 'grey', 'black']);
    expect(spread[0].grades.map((g) => g.zone)).toEqual([
      'easy', // yellow: Δ = 0 - 2 = -2
      'capacity', // brown: Δ = 1 - 2 = -1
      'strength', // grey: Δ = 2 - 2 = 0
      'project', // black: Δ = 3 - 2 = +1
    ]);

    // Single-visit pure color gym also recovers true non-alphabetical order
    const oneVisit = makeSession({
      id: 'c-one',
      startedAt: '2026-12-22T10:00:00Z',
      location: 'One-Visit Color',
      attempts: [
        makeAttempt({ grade: 'yellow', outcome: 'flash' }),
        makeAttempt({ grade: 'red', outcome: 'send' }),
        makeAttempt({ grade: 'blue', outcome: 'fail' }),
      ],
    });
    const oneBaseline = buildGradeBaseline([oneVisit], now);
    const oneScale = oneBaseline.scales.get(scaleKey('boulder', 'One-Visit Color'))!;
    expect(oneScale.orderedGrades).toEqual(['yellow', 'red', 'blue']);
  });

  it('treats numbered-color prefixes as gym-local numeric scales (not UIAA)', () => {
    const s = makeSession({
      id: 'nc1',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'Numbered Color Gym',
      attempts: [
        makeAttempt({ grade: '5 (blue)', outcome: 'flash' }),
        makeAttempt({ grade: '6: brown', outcome: 'send' }),
        makeAttempt({ grade: '7 - grey', outcome: 'fail' }),
      ],
    });
    const baseline = buildGradeBaseline([s], now);
    const scale = baseline.scales.get(scaleKey('boulder', 'Numbered Color Gym'))!;
    expect(scale.family).toBe('numeric');
    expect(scale.standardSystem).toBeNull(); // `-` in `7 - grey` is a separator, not UIAA
    expect(scale.gradeLabels.get(7)).toBe('7 - grey');
    expect(scale.gradeLabels.get(6)).toBe('6: brown');
    expect(scale.gradeLabels.get(5)).toBe('5 (blue)');
  });

  it('shares standard-system priors across route gyms and tracks route progression', () => {
    // Case 1: Benchmark UIAA route gym anchors a new all-onsight UIAA route gym
    const tk1 = makeSession({
      id: 'tk1',
      startedAt: '2026-12-01T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '7+', outcome: 'send' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
      ],
    });
    const tk2 = makeSession({
      id: 'tk2',
      startedAt: '2026-12-12T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'send' }),
      ],
    });
    const easyRouteGym = makeSession({
      id: 'rg-easy',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'New UIAA Gym',
      attempts: [
        makeAttempt({ activity: 'route', grade: '6-', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '6', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '6+', outcome: 'onsight' }),
      ],
    });

    const baseline = buildGradeBaseline([tk1, tk2, easyRouteGym], now);
    const tkScale = baseline.scales.get(scaleKey('route', 'TK'))!;
    const newScale = baseline.scales.get(scaleKey('route', 'New UIAA Gym'))!;

    expect(tkScale.standardSystem).toBe('uiaa');
    expect(tkScale.isBenchmark).toBe(true);
    expect(tkScale.maxValue).toBeCloseTo(8 - 1 / 3, 5);
    expect(newScale.standardSystem).toBe('uiaa');
    expect(newScale.isBenchmark).toBe(false);
    // Shared UIAA prior keeps New UIAA Gym anchored near 8- despite only onsighting up to 6+
    expect(newScale.maxValue).toBeGreaterThan(7.4);

    const easyStats = computeSessionStats(easyRouteGym, baseline);
    expect(easyStats.difficultyPct).toBeLessThan(45);
    expect(easyStats.volume).toBe(9); // 3 routes × 3

    // Case 2: Pooled non-benchmark UIAA route gyms (0 fails anywhere yet) share a common anchor
    const rgA = makeSession({
      id: 'rga',
      startedAt: '2026-12-09T10:00:00Z',
      location: 'Hall A',
      attempts: [
        makeAttempt({ activity: 'route', grade: '6-', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '6', outcome: 'onsight' }),
      ],
    });
    const rgB = makeSession({
      id: 'rgb',
      startedAt: '2026-12-22T10:00:00Z',
      location: 'Hall B',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7/7+', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '7+', outcome: 'send' }),
      ],
    });
    const pooledBase = buildGradeBaseline([rgA, rgB], now);
    const statsA = computeSessionStats(rgA, pooledBase);
    const statsB = computeSessionStats(rgB, pooledBase);
    // Hall A (6-, 6) is anchored to Hall B's 7+ via shared UIAA system -> much lower % max than Hall B
    expect(statsA.difficultyPct).toBeLessThan(30);
    expect(statsB.difficultyPct).toBeGreaterThan(statsA.difficultyPct * 2);
  });

  it('ages old unvisited gyms (> 12w) upward by contemporaneous benchmark progression', () => {
    // August: climber is at grade 5 on BW Ost and visits Trip Gym once
    const bwAug = makeSession({
      id: 'bw-aug',
      startedAt: '2026-08-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '4', outcome: 'flash' }),
        makeAttempt({ grade: '5', outcome: 'send' }),
        makeAttempt({ grade: '6', outcome: 'fail' }),
      ],
    });
    const tripAug = makeSession({
      id: 'trip-aug',
      startedAt: '2026-08-15T10:00:00Z', // > 12 weeks before Dec 27
      location: 'Trip Gym',
      attempts: [
        makeAttempt({ grade: '4', outcome: 'flash' }),
        makeAttempt({ grade: '5', outcome: 'send' }),
        makeAttempt({ grade: '6', outcome: 'fail' }),
        makeAttempt({ grade: '6', outcome: 'fail' }),
        makeAttempt({ grade: '6', outcome: 'fail' }),
      ],
    });

    // Baseline evaluated right after the trip (Aug 20): Trip Gym grade 5/6 was hard!
    const augBaseline = buildGradeBaseline([bwAug, tripAug], new Date('2026-08-20T12:00:00Z'));
    const tripScaleAtTime = augBaseline.scales.get(scaleKey('boulder', 'Trip Gym'))!;
    const tripStatsAtTime = computeSessionStats(tripAug, augBaseline);

    // December: climber progressed +2 grades on BW Ost (5 -> 7)
    const bwDec1 = makeSession({
      id: 'bw-dec1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const bwDec2 = makeSession({
      id: 'bw-dec2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });

    const decBaseline = buildGradeBaseline([bwAug, tripAug, bwDec1, bwDec2], now);
    const tripScaleAged = decBaseline.scales.get(scaleKey('boulder', 'Trip Gym'))!;
    const tripStatsAged = computeSessionStats(tripAug, decBaseline);

    // Trip Gym M_L aged upward by ~+2.0 (matching BW Ost's 5 -> 7 progression)
    expect(tripScaleAged.maxValue - tripScaleAtTime.maxValue).toBeCloseTo(2.0, 1);
    expect(tripStatsAtTime.difficultyPct).toBeGreaterThan(70);
    expect(tripStatsAged.difficultyPct).toBeLessThan(30);
  });

  it('fits personal MAP logistic curves once benchmark data reaches >= 15 non-working & >= 5 fails', () => {
    const smallSession1 = makeSession({
      id: 'sm1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const smallSession2 = makeSession({
      id: 'sm2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const smallBase = buildGradeBaseline([smallSession1, smallSession2], now);
    // Below threshold (5 non-working < 15) -> default boulder prior
    expect(smallBase.curves.get('boulder')).toEqual({
      send: { a: -2.0, b: -1.6 },
      flash: { a: -3.4, b: -1.8 },
    });

    // Above threshold: >= 15 non-working attempts & >= 5 fails -> personal MAP fit moves from default
    const rich1 = makeSession({
      id: 'r1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 5 }, () => makeAttempt({ grade: '5', outcome: 'flash' })),
        ...Array.from({ length: 5 }, () => makeAttempt({ grade: '6', outcome: 'flash' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const rich2 = makeSession({
      id: 'r2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '6', outcome: 'send' })),
        ...Array.from({ length: 4 }, () => makeAttempt({ grade: '7', outcome: 'fail' })),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const richBase = buildGradeBaseline([rich1, rich2], now);
    const fitted = richBase.curves.get('boulder')!;
    expect(fitted.send.b).toBeLessThan(0);
    expect(fitted.flash.b).toBeLessThan(0);
    expect(fitted.send.a).not.toBe(-2.0);
  });

  it('keeps outlier labels like comp from distorting a dominant numeric scale', () => {
    const s1 = makeSession({
      id: 'bw1',
      startedAt: '2026-12-15T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const s2 = makeSession({
      id: 'bw2',
      startedAt: '2026-12-25T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
        makeAttempt({ grade: 'comp', outcome: 'send' }),
      ],
    });
    const gymBaseline = buildGradeBaseline([s1, s2], now);
    expect(
      attemptEffort(makeAttempt({ grade: '7', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toMatchObject({ load: 1, volume: 1, difficulty: 1, zone: 'strength' });
    expect(
      attemptEffort(makeAttempt({ grade: '6', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toMatchObject({ load: 0.5, volume: 1, difficulty: 0.5, zone: 'capacity' });
    expect(
      attemptEffort(makeAttempt({ grade: 'comp', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toMatchObject({ load: 1, volume: 1, difficulty: 1 });
  });
});

describe('duration, outcome mix, grade spread, tags', () => {
  it('computes duration from start/first attempt to last attempt', () => {
    expect(sessionDurationMinutes(makeSession({ attempts: [] }))).toBeNull();
    const s = makeSession({
      startedAt: '2026-12-27T10:00:00Z',
      attempts: [
        makeAttempt({ loggedAt: '2026-12-27T10:05:00Z' }),
        makeAttempt({ loggedAt: '2026-12-27T11:15:00Z' }),
      ],
    });
    expect(sessionDurationMinutes(s)).toBe(75);
    expect(formatDuration(75)).toBe('1h 15m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(42)).toBe('42m');
    expect(formatDuration(0)).toBe('—');
    expect(formatDuration(null)).toBe('—');
  });

  it('computes outcome mix grouping onsight and flash together', () => {
    const mix = computeOutcomeMix([
      makeAttempt({ activity: 'route', outcome: 'onsight' }),
      makeAttempt({ outcome: 'flash' }),
      makeAttempt({ outcome: 'send' }),
      makeAttempt({ outcome: 'fail' }),
      makeAttempt({ outcome: 'working' }),
    ]);
    expect(mix).toEqual({ flash: 2, send: 1, fail: 1, working: 1, total: 5 });
  });

  it('sorts grades naturally and computes per-activity grade spread & topTags', () => {
    expect(['7', '4', '10', '6'].sort(compareGrades)).toEqual(['4', '6', '7', '10']);
    expect(['6+', '6-', '6'].sort(compareGrades)).toEqual(['6-', '6', '6+']);
    expect(['7+', '6/6+', '7-/7', '6-', '7/7+', '6+', '7-'].sort(compareGrades)).toEqual([
      '6-',
      '6/6+',
      '6+',
      '7-',
      '7-/7',
      '7/7+',
      '7+',
    ]);
    expect(['6b', '6a+', '6a'].sort(compareGrades)).toEqual(['6a', '6a+', '6b']);
    expect(['v10', 'v4', 'v5'].sort(compareGrades)).toEqual(['v4', 'v5', 'v10']);
    expect(['5.11a', '5.10+', '5.10-', '5.9', '5.10b', '5.10a'].sort(compareGrades)).toEqual([
      '5.9',
      '5.10-',
      '5.10a',
      '5.10b',
      '5.10+',
      '5.11a',
    ]);
    expect(['7 - grey', '5 (blue)', '10 - black', '6: brown'].sort(compareGrades)).toEqual([
      '5 (blue)',
      '6: brown',
      '7 - grey',
      '10 - black',
    ]);

    const attempts = [
      makeAttempt({ activity: 'boulder', grade: '5', outcome: 'flash' }),
      makeAttempt({ activity: 'boulder', grade: '6', outcome: 'fail', tags: ['crimp'] }),
      makeAttempt({ activity: 'boulder', grade: '6', outcome: 'send', tags: ['crimp', 'power'] }),
      makeAttempt({ activity: 'route', grade: '7-', outcome: 'onsight' }),
    ];
    expect(computeGradeSpread(attempts)).toEqual([
      {
        activity: 'boulder',
        grades: [
          { grade: '5', sent: 1, tries: 1 },
          { grade: '6', sent: 1, tries: 2 },
        ],
      },
      {
        activity: 'route',
        grades: [{ grade: '7-', sent: 1, tries: 1 }],
      },
    ]);
    expect(topTags(attempts)).toEqual([
      { tag: 'crimp', count: 2 },
      { tag: 'power', count: 1 },
    ]);
  });
});

describe('computePeriodTimeline', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const sOld = makeSession({
    id: 'old',
    startedAt: '2026-10-28T10:00:00Z',
    location: 'BW Ost',
    attempts: [makeAttempt({ grade: '5', outcome: 'send', tags: ['oldtag'] })],
  });
  const sMid = makeSession({
    id: 'mid',
    startedAt: '2026-12-05T10:00:00Z',
    location: 'BW Ost',
    attempts: [
      makeAttempt({ grade: '6', outcome: 'flash' }),
      makeAttempt({ grade: '6', outcome: 'send', tags: ['crimp'] }),
      makeAttempt({ grade: '7', outcome: 'fail' }),
      makeAttempt({ grade: '7', outcome: 'fail' }),
    ],
  });
  const sRecent = makeSession({
    id: 'recent',
    startedAt: '2026-12-26T10:00:00Z',
    location: 'BW Ost',
    attempts: [
      makeAttempt({ grade: '7', outcome: 'fail' }),
      makeAttempt({ grade: '7', outcome: 'send', tags: ['crimp', 'pumped'] }),
    ],
  });
  const sEmpty = makeSession({
    id: 'empty',
    startedAt: '2026-12-27T09:00:00Z',
    location: 'BW Ost',
    attempts: [],
  });

  it('filters by 4w/all, skips empty sessions, and returns uncoupled volume, peak, and windowZones', () => {
    const t4 = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], '4w', now);
    expect(t4.points.map((p) => p.sessionId)).toEqual(['mid', 'recent']);
    expect(t4.points[0].volume).toBe(3.6); // 2 + 2*0.8
    expect(t4.points[0].peakDifficultyPct).toBe(100);
    expect(t4.points[1].difficultyPct).toBe(100);
    expect(t4.points[1].volume).toBe(1.8); // 0.8 + 1
    expect(t4.windowZones).toEqual({ easy: 0, capacity: 2, strength: 3.4, project: 0 });
    expect(t4.maxVolume).toBe(3.6);
    expect(t4.tags).toEqual([
      { tag: 'crimp', count: 2 },
      { tag: 'pumped', count: 1 },
    ]);
    expect(t4.ticks).toHaveLength(4);

    const tAll = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], 'all', now);
    expect(tAll.points.map((p) => p.sessionId)).toEqual(['old', 'mid', 'recent']);
    expect(tAll.points[0].difficultyPct).toBe(25); // old grade 5 vs current max 7
    expect(tAll.windowZones.easy).toBe(1);
    expect(tAll.tags.map((t) => t.tag)).toContain('oldtag');
  });
});

describe('Stage 2b helpers: session trail, calibrated grade guides, and block hints', () => {
  const now = new Date('2026-12-27T12:00:00Z');

  it('computes cumulative session trail checkpoints ending at the session final state', () => {
    const bw1 = makeSession({
      id: 'bw1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const bw2 = makeSession({
      id: 'bw2',
      startedAt: '2026-12-26T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '5', outcome: 'flash' }),
        makeAttempt({ grade: '5', outcome: 'flash' }),
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const baseline = buildGradeBaseline([bw1, bw2], now);
    const stats = computeSessionStats(bw2, baseline);
    const trail = computeSessionTrail(bw2, baseline);

    expect(trail.length).toBeGreaterThanOrEqual(3);
    // Early warmup checkpoint has lower volume and lower peak intensity than final point
    expect(trail[0].volume).toBeLessThan(stats.volume);
    expect(trail[0].peakDifficultyPct).toBeLessThan(stats.peakDifficultyPct);
    // Final checkpoint matches exact session stats
    const last = trail[trail.length - 1];
    expect(last).toEqual({
      attemptCount: 6,
      peakDifficultyPct: stats.peakDifficultyPct,
      volume: stats.volume,
    });
  });

  it('formats calibrated grade guides in each gym native scale (plain numeric, V, UIAA, French, YDS, color)', () => {
    // Benchmark plain integer gym (M = 7)
    const bw1 = makeSession({
      id: 'b1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'fail' }),
      ],
    });
    const bw2 = makeSession({
      id: 'b2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '7', outcome: 'fail' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
      ],
    });
    const bwBase = buildGradeBaseline([bw1, bw2], now);
    expect(computeCalibratedGradeGuide(bwBase.scales.get(scaleKey('boulder', 'BW Ost'))!)).toEqual({
      easy: '≤ 5',
      capacity: '6',
      strength: '7',
      project: '8+',
    });

    // Kilter V-scale benchmark (M = v5)
    const k1 = makeSession({
      id: 'k1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ activity: 'kilter', angle: '40', grade: 'v5', outcome: 'fail' }),
        makeAttempt({ activity: 'kilter', angle: '40', grade: 'v5', outcome: 'fail' }),
      ],
    });
    const k2 = makeSession({
      id: 'k2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ activity: 'kilter', angle: '40', grade: 'v5', outcome: 'fail' }),
        makeAttempt({ activity: 'kilter', angle: '40', grade: 'v5', outcome: 'send' }),
      ],
    });
    const kBase = buildGradeBaseline([k1, k2], now);
    expect(computeCalibratedGradeGuide(kBase.scales.get('kilter')!)).toEqual({
      easy: '≤ v3',
      capacity: 'v4',
      strength: 'v5',
      project: 'v6+',
    });

    // Pure color gym (yellow < brown < grey < black, M = grey)
    const c1 = makeSession({
      id: 'cg1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'Color Gym',
      attempts: [
        makeAttempt({ grade: 'yellow', outcome: 'flash' }),
        makeAttempt({ grade: 'brown', outcome: 'send' }),
        makeAttempt({ grade: 'grey', outcome: 'fail' }),
        makeAttempt({ grade: 'grey', outcome: 'fail' }),
        makeAttempt({ grade: 'black', outcome: 'fail' }),
      ],
    });
    const c2 = makeSession({
      id: 'cg2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'Color Gym',
      attempts: [
        makeAttempt({ grade: 'brown', outcome: 'flash' }),
        makeAttempt({ grade: 'grey', outcome: 'send' }),
        makeAttempt({ grade: 'black', outcome: 'fail' }),
      ],
    });
    const cBase = buildGradeBaseline([c1, c2], now);
    expect(
      computeCalibratedGradeGuide(cBase.scales.get(scaleKey('boulder', 'Color Gym'))!),
    ).toEqual({
      easy: '≤ yellow',
      capacity: 'brown',
      strength: 'grey',
      project: 'black',
    });

    // UIAA route benchmark (M = 8-)
    const r1 = makeSession({
      id: 'r1',
      startedAt: '2026-12-10T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
      ],
    });
    const r2 = makeSession({
      id: 'r2',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'fail' }),
        makeAttempt({ activity: 'route', grade: '8-', outcome: 'send' }),
      ],
    });
    const rBase = buildGradeBaseline([r1, r2], now);
    const uiaaGuide = computeCalibratedGradeGuide(rBase.scales.get(scaleKey('route', 'TK'))!);
    expect(uiaaGuide.easy).toMatch(/^≤ 6/);
    expect(uiaaGuide.strength).toContain('8-');
    expect(uiaaGuide.project).not.toContain('++');
  });

  it('builds dynamic 4-row block hints and scales route sessions by ÷ 3', () => {
    const guide = { easy: '≤ 5', capacity: '6', strength: '7', project: '8+' };

    // Mid-session boulder at Peak 100%, Vol 10 -> Deload & Capacity passed, Strength on-track
    const boulderHints = computeSessionBlockHints(
      { volume: 10, peakDifficultyPct: 100 },
      guide,
      'boulder',
    );
    expect(boulderHints).toHaveLength(4);
    expect(boulderHints[0]).toMatchObject({ zone: 'easy', status: 'passed' });
    expect(boulderHints[1]).toMatchObject({ zone: 'capacity', status: 'passed' });
    expect(boulderHints[2]).toMatchObject({
      zone: 'strength',
      status: 'on-track',
      gradeBadge: '7',
    });
    expect(boulderHints[2].hint).toContain('tries on 7');
    expect(boulderHints[3].hint).toContain('Switch to 8+ now');

    // Route session at Peak 50%, Vol 9 (3 routes) -> remaining volume scaled ÷ 3 to routes
    const routeGuide = { easy: '≤ 6-', capacity: '6–7', strength: '7+–8-', project: '≥ 8' };
    const routeHints = computeSessionBlockHints(
      { volume: 9, peakDifficultyPct: 50 },
      routeGuide,
      'route',
    );
    expect(routeHints[1]).toMatchObject({ zone: 'capacity', status: 'on-track' });
    expect(routeHints[1].hint).toContain('routes on 6–7');
    expect(routeHints[2].hint).toContain('routes on 7+–8-');

    // zonePercentages always sums to 100 for non-empty volumes
    const pcts = zonePercentages({ easy: 1, capacity: 1, strength: 1, project: 0 });
    expect(pcts.easy + pcts.capacity + pcts.strength + pcts.project).toBe(100);
  });
});
