import type { Attempt, Session } from './types';

let seq = 0;

/** A valid attempt with sensible defaults; ids and times increase with each call. */
export function makeAttempt(overrides: Partial<Attempt> = {}): Attempt {
  seq++;
  return {
    id: `a${seq}`,
    loggedAt: new Date(Date.UTC(2026, 11, 27, 10, seq)).toISOString(),
    activity: 'boulder',
    grade: 'v4',
    outcome: 'flash',
    ...overrides,
  } as Attempt;
}

/** A valid session with sensible defaults; ids and times increase with each call. */
export function makeSession(overrides: Partial<Session> = {}): Session {
  seq++;
  return {
    id: `s${seq}`,
    startedAt: new Date(Date.UTC(2026, 11, 27, 10, seq)).toISOString(),
    location: 'BW Ost',
    attempts: [],
    ...overrides,
  };
}
