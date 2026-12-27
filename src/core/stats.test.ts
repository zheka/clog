import { describe, expect, it } from 'vitest';
import {
  compareGrades,
  computeGradeSpread,
  computeOutcomeMix,
  computePeriodTimeline,
  computeSessionStats,
  formatDuration,
  isHardAttempt,
  sessionDurationMinutes,
  topHardTags,
} from './stats';
import { makeAttempt, makeSession } from './test-helpers';

describe('isHardAttempt', () => {
  it('treats untagged flash and onsight as not hard, and everything else as hard', () => {
    expect(isHardAttempt(makeAttempt({ outcome: 'flash' }))).toBe(false);
    expect(isHardAttempt(makeAttempt({ activity: 'route', outcome: 'onsight' }))).toBe(false);
    expect(isHardAttempt(makeAttempt({ outcome: 'flash', hard: ['crimp'] }))).toBe(true);
    expect(isHardAttempt(makeAttempt({ outcome: 'send' }))).toBe(true);
    expect(isHardAttempt(makeAttempt({ outcome: 'fail' }))).toBe(true);
    expect(isHardAttempt(makeAttempt({ outcome: 'working' }))).toBe(true);
  });
});

describe('duration, outcome mix, grade spread, hard tags', () => {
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

  it('sorts grades naturally (numeric, UIAA, French, V-scale)', () => {
    expect(['7', '4', '10', '6'].sort(compareGrades)).toEqual(['4', '6', '7', '10']);
    expect(['6+', '6-', '6'].sort(compareGrades)).toEqual(['6-', '6', '6+']);
    expect(['6b', '6a+', '6a'].sort(compareGrades)).toEqual(['6a', '6a+', '6b']);
    expect(['v10', 'v4', 'v5'].sort(compareGrades)).toEqual(['v4', 'v5', 'v10']);
  });

  it('computes per-activity grade spread and weighted volume', () => {
    const s = makeSession({
      startedAt: '2026-12-27T10:00:00Z',
      attempts: [
        makeAttempt({
          activity: 'boulder',
          grade: '5',
          outcome: 'flash',
          loggedAt: '2026-12-27T10:00:00Z',
        }),
        makeAttempt({
          activity: 'boulder',
          grade: '6',
          outcome: 'fail',
          hard: ['crimp'],
          loggedAt: '2026-12-27T10:10:00Z',
        }),
        makeAttempt({
          activity: 'boulder',
          grade: '6',
          outcome: 'send',
          hard: ['crimp', 'power'],
          loggedAt: '2026-12-27T10:20:00Z',
        }),
        makeAttempt({
          activity: 'route',
          grade: '7-',
          outcome: 'onsight',
          loggedAt: '2026-12-27T10:30:00Z',
        }),
      ],
    });
    const stats = computeSessionStats(s);
    expect(stats.tries).toBe(4);
    expect(stats.weightedVolume).toBe(6); // 3 boulder * 1 + 1 route * 3
    expect(stats.hardCount).toBe(2);
    expect(stats.hardPct).toBe(50);
    expect(stats.durationMinutes).toBe(30);
    expect(stats.gradeSpread).toEqual([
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
    expect(stats.hardTags).toEqual([
      { tag: 'crimp', count: 2 },
      { tag: 'power', count: 1 },
    ]);
  });

  it('orders topHardTags by count descending then recency', () => {
    const tags = topHardTags([
      makeAttempt({ hard: ['old'] }),
      makeAttempt({ hard: ['recent'] }),
      makeAttempt({ hard: ['frequent'] }),
      makeAttempt({ hard: ['frequent'] }),
    ]);
    expect(tags).toEqual([
      { tag: 'frequent', count: 2 },
      { tag: 'recent', count: 1 },
      { tag: 'old', count: 1 },
    ]);
  });

  it('computeGradeSpread skips attempts without grade', () => {
    const a = makeAttempt();
    delete a.grade;
    expect(computeGradeSpread([a])).toEqual([]);
  });
});

describe('computePeriodTimeline', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const sOld = makeSession({
    id: 'old',
    startedAt: '2026-10-28T10:00:00Z',
    attempts: [makeAttempt({ outcome: 'fail', hard: ['oldtag'] })],
  });
  const sMid = makeSession({
    id: 'mid',
    startedAt: '2026-12-05T10:00:00Z',
    attempts: [
      makeAttempt({ outcome: 'flash' }),
      makeAttempt({ outcome: 'send', hard: ['crimp'] }),
    ],
  });
  const sRecent = makeSession({
    id: 'recent',
    startedAt: '2026-12-26T10:00:00Z',
    attempts: [makeAttempt({ activity: 'route', outcome: 'fail', hard: ['crimp', 'pumped'] })],
  });
  const sEmpty = makeSession({
    id: 'empty',
    startedAt: '2026-12-27T09:00:00Z',
    attempts: [],
  });

  it('filters sessions by 4w, 8w, and all, skipping 0-attempt sessions', () => {
    const t4 = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], '4w', now);
    expect(t4.points.map((p) => p.sessionId)).toEqual(['mid', 'recent']);
    expect(t4.points[0].hardPct).toBe(50);
    expect(t4.points[0].volume).toBe(2);
    expect(t4.points[1].hardPct).toBe(100);
    expect(t4.points[1].volume).toBe(3);
    expect(t4.maxVolume).toBe(3);
    expect(t4.hardTags).toEqual([
      { tag: 'crimp', count: 2 },
      { tag: 'pumped', count: 1 },
    ]);
    expect(t4.points[0].x).toBeLessThan(t4.points[1].x);
    expect(t4.ticks).toHaveLength(4);

    const tAll = computePeriodTimeline([sOld, sMid, sRecent, sEmpty], 'all', now);
    expect(tAll.points.map((p) => p.sessionId)).toEqual(['old', 'mid', 'recent']);
    expect(tAll.hardTags.map((t) => t.tag)).toContain('oldtag');
  });
});
