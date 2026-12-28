import { describe, expect, it } from 'vitest';
import {
  attemptEffort,
  buildGradeBaseline,
  compareGrades,
  computeGradeSpread,
  computeOutcomeMix,
  computePeriodTimeline,
  computeSessionStats,
  formatDuration,
  gradeFactor,
  parseGradeValue,
  sessionDurationMinutes,
  topTags,
} from './stats';
import { makeAttempt, makeSession } from './test-helpers';

describe('parseGradeValue & gradeFactor', () => {
  it('parses V-scale, French, UIAA/numeric, and YDS grades onto consistent steps', () => {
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
    expect(parseGradeValue('blue')).toBeNull();
  });

  it('decays exponentially below max and caps projecting above max at 1.5x', () => {
    expect(gradeFactor(0)).toBe(1);
    expect(gradeFactor(-1)).toBe(0.5);
    expect(gradeFactor(-2)).toBe(0.25);
    expect(gradeFactor(-3)).toBe(0.125);
    expect(gradeFactor(1)).toBe(1.5);
    expect(gradeFactor(3)).toBe(1.5);
  });
});

describe('Load & Difficulty model', () => {
  const now = new Date('2026-12-27T12:00:00Z');

  it('distinguishes deload, old sessions after improvement, capacity, and projecting', () => {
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
    const oldStats = computeSessionStats(oldSession, baseline);
    const deloadStats = computeSessionStats(deloadSession, baseline);
    const capacityStats = computeSessionStats(capacitySession, baseline);
    const strengthStats = computeSessionStats(strengthSession, baseline);

    // Current recent max is 7 -> old 5s look like deload
    expect(deloadStats.load).toBe(1.8);
    expect(deloadStats.difficultyPct).toBe(20);
    expect(oldStats.load).toBe(2.5);
    expect(oldStats.difficultyPct).toBe(25);
    // Capacity & Strength both have high Load, separated cleanly by Difficulty
    expect(capacityStats.load).toBe(8);
    expect(capacityStats.difficultyPct).toBe(47);
    expect(strengthStats.load).toBe(7.2);
    expect(strengthStats.difficultyPct).toBe(90);
    // Recent 8w median load computed from the 3 recent sessions (1.8, 7.2, 8.0) -> 7.2
    expect(baseline.recentMedianLoad).toBe(7.2);
  });

  it('handles working differently when tagged (crux work) vs untagged (checking holds)', () => {
    const s = makeSession({
      location: 'BW Ost',
      attempts: [makeAttempt({ grade: '7', outcome: 'send' })],
    });
    const baseline = buildGradeBaseline([s], now);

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

    expect(untagged).toEqual({ load: 0.25, difficulty: 0.25 });
    expect(tagged).toEqual({ load: 0.5, difficulty: 1 });
  });

  it('weights routes higher than boulders for Load while keeping Difficulty scale-independent', () => {
    const s = makeSession({
      location: 'Crag Hall',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7-', outcome: 'onsight' }),
        makeAttempt({ activity: 'boulder', grade: '6', outcome: 'send' }),
      ],
    });
    const baseline = buildGradeBaseline([s], now);
    const stats = computeSessionStats(s, baseline);
    expect(stats.load).toBe(4); // 3 (route at max) + 1 (boulder at max)
    expect(stats.difficultyPct).toBe(100);
  });

  it('falls back cleanly to rank order for non-numeric gym grades', () => {
    const s = makeSession({
      location: 'Color Gym',
      attempts: [
        makeAttempt({ grade: 'blue', outcome: 'send' }),
        makeAttempt({ grade: 'green', outcome: 'send' }),
      ],
    });
    const baseline = buildGradeBaseline([s], now);
    const stats = computeSessionStats(s, baseline);
    expect(stats.load).toBe(1.5); // 1.0 (green) + 0.5 (blue)
    expect(stats.difficultyPct).toBe(83);
  });

  it('keeps UIAA split grades and outlier labels from distorting the dominant numeric scale', () => {
    const tkHard = makeSession({
      id: 'tk-hard',
      startedAt: '2026-12-22T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '7/7+', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '7+', outcome: 'send' }),
      ],
    });
    const tkEasy = makeSession({
      id: 'tk-easy',
      startedAt: '2026-12-09T10:00:00Z',
      location: 'TK',
      attempts: [
        makeAttempt({ activity: 'route', grade: '6-', outcome: 'onsight' }),
        makeAttempt({ activity: 'route', grade: '6', outcome: 'onsight' }),
      ],
    });
    const tkBaseline = buildGradeBaseline([tkEasy, tkHard], now);
    const easyStats = computeSessionStats(tkEasy, tkBaseline);
    // 6- (-5/3 from 7+) -> 0.315, 6 (-4/3 from 7+) -> 0.397; route weight 3x -> ~2.1 load, ~36% max
    expect(easyStats.difficultyPct).toBeGreaterThanOrEqual(34);
    expect(easyStats.difficultyPct).toBeLessThanOrEqual(38);

    const gymWithComp = makeSession({
      id: 'bw',
      startedAt: '2026-12-25T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        makeAttempt({ grade: '6', outcome: 'send' }),
        makeAttempt({ grade: '7', outcome: 'send' }),
        makeAttempt({ grade: 'comp', outcome: 'send' }),
      ],
    });
    const gymBaseline = buildGradeBaseline([gymWithComp], now);
    // Numeric family (max 7) is preserved: 7 -> 1.0, 6 -> 0.5, outlier 'comp' -> neutral 1.0
    expect(
      attemptEffort(makeAttempt({ grade: '7', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toEqual({
      load: 1,
      difficulty: 1,
    });
    expect(
      attemptEffort(makeAttempt({ grade: '6', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toEqual({
      load: 0.5,
      difficulty: 0.5,
    });
    expect(
      attemptEffort(makeAttempt({ grade: 'comp', outcome: 'send' }), 'BW Ost', gymBaseline),
    ).toEqual({
      load: 1,
      difficulty: 1,
    });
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
    ],
  });
  const sRecent = makeSession({
    id: 'recent',
    startedAt: '2026-12-26T10:00:00Z',
    location: 'BW Ost',
    attempts: [makeAttempt({ grade: '7', outcome: 'send', tags: ['crimp', 'pumped'] })],
  });
  const sEmpty = makeSession({
    id: 'empty',
    startedAt: '2026-12-27T09:00:00Z',
    location: 'BW Ost',
    attempts: [],
  });

  it('filters by 4w/all, skips empty sessions, and anchors all points to current recent max', () => {
    const t4 = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], '4w', now);
    expect(t4.points.map((p) => p.sessionId)).toEqual(['mid', 'recent']);
    expect(t4.points[0].difficultyPct).toBe(50); // grade 6 vs max 7
    expect(t4.points[1].difficultyPct).toBe(100); // grade 7 vs max 7
    expect(t4.tags).toEqual([
      { tag: 'crimp', count: 2 },
      { tag: 'pumped', count: 1 },
    ]);
    expect(t4.ticks).toHaveLength(4);

    const tAll = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], 'all', now);
    expect(tAll.points.map((p) => p.sessionId)).toEqual(['old', 'mid', 'recent']);
    expect(tAll.points[0].difficultyPct).toBe(25); // old grade 5 vs current max 7
    expect(tAll.tags.map((t) => t.tag)).toContain('oldtag');
  });
});
