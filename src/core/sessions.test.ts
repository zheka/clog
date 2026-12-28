import { describe, expect, it } from 'vitest';
import {
  createSession,
  fromLocalDateTimeInput,
  getActiveSession,
  isSessionActive,
  lastActivityTime,
  localDay,
  sessionActivities,
  sortSessionsByTime,
  toLocalDateTimeInput,
  updateSession,
} from './sessions';
import { makeAttempt, makeSession } from './test-helpers';

describe('createSession / updateSession', () => {
  it('creates a session with optional ratings omitted when unset', () => {
    const now = new Date('2026-12-27T10:50:00.000Z');
    const s = createSession({ location: 'BW Ost' }, now);
    expect(s).toEqual({
      id: expect.any(String),
      startedAt: '2026-12-27T10:50:00.000Z',
      location: 'BW Ost',
      attempts: [],
    });
    expect('before' in s).toBe(false);
    expect('after' in s).toBe(false);
  });

  it('updates location, startedAt, and sets or clears before/after ratings', () => {
    const s = makeSession({ location: 'BW Ost' });
    const rated = updateSession(s, {
      before: 1,
      after: 0,
      location: 'Boulderwelt',
      startedAt: '2026-12-25T09:30:00.000Z',
    });
    expect(rated.location).toBe('Boulderwelt');
    expect(rated.startedAt).toBe('2026-12-25T09:30:00.000Z');
    expect(rated.before).toBe(1);
    expect(rated.after).toBe(0);

    const cleared = updateSession(rated, { before: null, after: null });
    expect('before' in cleared).toBe(false);
    expect('after' in cleared).toBe(false);
    expect(cleared.startedAt).toBe('2026-12-25T09:30:00.000Z');
  });

  it('round-trips local datetime-local values and rejects invalid inputs', () => {
    const iso = fromLocalDateTimeInput('2026-12-24T18:45');
    expect(iso).not.toBeNull();
    expect(toLocalDateTimeInput(iso!)).toBe('2026-12-24T18:45');
    expect(fromLocalDateTimeInput('')).toBeNull();
    expect(fromLocalDateTimeInput('2026-02-30T10:00')).toBeNull();
    expect(toLocalDateTimeInput('not-a-date')).toBe('');
  });
});

describe('active session detection', () => {
  const now = new Date('2026-12-27T14:00:00.000Z');

  it('is active when after is unset and last activity is within sameSessionHours', () => {
    const s = makeSession({
      startedAt: '2026-12-27T09:00:00.000Z',
      attempts: [makeAttempt({ loggedAt: '2026-12-27T11:30:00.000Z' })],
    });
    expect(lastActivityTime(s)).toBe(Date.parse('2026-12-27T11:30:00.000Z'));
    expect(isSessionActive(s, now, 4)).toBe(true);
    expect(isSessionActive(s, now, 2)).toBe(false);
  });

  it('is closed immediately when after is set', () => {
    const s = makeSession({
      startedAt: '2026-12-27T13:30:00.000Z',
      after: 0,
    });
    expect(isSessionActive(s, now, 4)).toBe(false);
  });

  it('getActiveSession inspects only the latest session by startedAt', () => {
    const olderOpen = makeSession({ startedAt: '2026-12-27T12:00:00.000Z' });
    const newerClosed = makeSession({ startedAt: '2026-12-27T13:00:00.000Z', after: -1 });
    expect(getActiveSession([olderOpen, newerClosed], now, 4)).toBeNull();

    const newerOpen = makeSession({ startedAt: '2026-12-27T13:00:00.000Z' });
    expect(getActiveSession([olderOpen, newerOpen], now, 4)?.id).toBe(newerOpen.id);
    expect(getActiveSession([], now, 4)).toBeNull();
  });
});

describe('sorting & activities', () => {
  it('sorts sessions and nested attempts oldest first', () => {
    const a1 = makeAttempt({ loggedAt: '2026-12-27T10:05:00Z' });
    const a2 = makeAttempt({ loggedAt: '2026-12-27T10:01:00Z' });
    const s1 = makeSession({ startedAt: '2026-12-27T10:00:00Z', attempts: [a1, a2] });
    const s2 = makeSession({ startedAt: '2026-12-26T10:00:00Z', attempts: [] });
    const sorted = sortSessionsByTime([s1, s2]);
    expect(sorted.map((s) => s.id)).toEqual([s2.id, s1.id]);
    expect(sorted[1].attempts.map((a) => a.id)).toEqual([a2.id, a1.id]);
  });

  it('orders distinct session activities in config order', () => {
    const s = makeSession({
      attempts: [
        makeAttempt({ activity: 'kilter', angle: '40' }),
        makeAttempt({ activity: 'boulder' }),
        makeAttempt({ activity: 'kilter', angle: '40' }),
      ],
    });
    expect(sessionActivities(s)).toEqual(['boulder', 'kilter']);
  });

  it('formats localDay as YYYY-MM-DD', () => {
    expect(localDay('2026-12-27T12:00:00.000Z')).toMatch(/^2026-12-27$/);
  });
});
