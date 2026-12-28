import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM script without declarations
import { migrateV1ToV2 } from '../../scripts/migrate-v1-to-v2.mjs';
import type { Attempt, Session } from '../core/types';
import {
  BackupError,
  backupFileName,
  createBackup,
  isNewerVersion,
  parseBackup,
  validateBackup,
  versionProblem,
} from './backup';

const attempt: Attempt = {
  id: 'a1',
  loggedAt: '2026-12-27T11:40:12.000Z',
  activity: 'kilter',
  angle: '40',
  grade: 'v4',
  outcome: 'send',
  tags: ['crimp', 'body tension'],
};

const session: Session = {
  id: 's1',
  startedAt: '2026-12-27T10:50:00.000Z',
  location: 'BW Ost',
  before: 0,
  after: 1,
  attempts: [attempt],
};

const backup = (patch: Record<string, unknown> = {}) => ({
  version: 'clog 0.2.0',
  exportedAt: '2026-12-27T22:30:00.000Z',
  sessions: [session],
  ...patch,
});

const problemsWithAttempt = (a: Record<string, unknown>) =>
  validateBackup(backup({ sessions: [{ ...session, attempts: [{ ...attempt, ...a }] }] }));

const problemsWithSession = (s: Record<string, unknown>) =>
  validateBackup(backup({ sessions: [{ ...session, ...s }] }));

describe('createBackup / parseBackup', () => {
  it('writes a versioned clog 0.2.0 backup', () => {
    const now = new Date('2026-12-27T22:30:00Z');
    expect(createBackup([session], now)).toEqual({
      version: 'clog 0.2.0',
      exportedAt: '2026-12-27T22:30:00.000Z',
      sessions: [session],
    });
  });

  it('round-trips, returning sessions and attempts oldest first', () => {
    const aEarlier = { ...attempt, id: 'a0', loggedAt: '2026-12-27T11:00:00.000Z' };
    const sEarlier = { ...session, id: 's0', startedAt: '2026-12-26T10:00:00.000Z', attempts: [] };
    const sLater = { ...session, attempts: [attempt, aEarlier] };
    const parsed = parseBackup(JSON.stringify(createBackup([sLater, sEarlier])));
    expect(parsed.sessions.map((s) => s.id)).toEqual(['s0', 's1']);
    expect(parsed.sessions[1].attempts.map((a) => a.id)).toEqual(['a0', 'a1']);
  });

  it('throws on invalid JSON, and a BackupError listing problems', () => {
    expect(() => parseBackup('not json')).toThrow(SyntaxError);
    const text = JSON.stringify(
      backup({
        sessions: [{ ...session, attempts: [{ ...attempt, outcome: 'flashh', activity: 'ice' }] }],
      }),
    );
    expect(() => parseBackup(text)).toThrow(BackupError);
    try {
      parseBackup(text);
    } catch (err) {
      expect((err as BackupError).problems).toHaveLength(2);
      expect((err as Error).message).toMatch(
        /^Import refused: 2 problems\n {2}session #1, attempt #1/,
      );
    }
  });
});

describe('versionProblem / isNewerVersion', () => {
  it('accepts clog 0.2.0 and refuses older, newer, and legacy versions', () => {
    expect(versionProblem('clog 0.2.0')).toBeNull();
    expect(versionProblem('clog 0.1.0')).toMatch(/older than this app/);
    expect(versionProblem('clog 0.2.1')).toMatch(/newer than this app/);
    expect(versionProblem('clog 0.3.0')).toMatch(/newer/);
    expect(versionProblem('clog 1.0.0')).toMatch(/newer/);
    expect(versionProblem('1.2.0')).toMatch(/not a clog backup version/);
    expect(versionProblem(undefined)).toMatch(/not a clog backup version/);

    expect(isNewerVersion('clog 0.2.1')).toBe(true);
    expect(isNewerVersion('clog 0.3.0')).toBe(true);
    expect(isNewerVersion('clog 0.2.0')).toBe(false);
    expect(isNewerVersion('clog 0.1.0')).toBe(false);
    expect(isNewerVersion('9.9.9')).toBe(false);
  });
});

describe('validateBackup', () => {
  it('accepts a valid backup and an empty sessions list', () => {
    expect(validateBackup(backup())).toEqual([]);
    expect(validateBackup(backup({ sessions: [] }))).toEqual([]);
  });

  it('refuses non-objects, non-array sessions, and legacy shapes', () => {
    expect(validateBackup([session])).toEqual([
      'the file is not a clog backup (expected a JSON object)',
    ]);
    expect(validateBackup(backup({ sessions: 'none' }))).toEqual(['"sessions" must be a list']);
    expect(validateBackup(backup({ version: 'clog 0.1.0' }))).toHaveLength(1);
  });

  it('validates session structure: id, startedAt, location, before/after, unknown keys', () => {
    expect(problemsWithSession({ location: '' })).toEqual([
      'session #1 (id s1…): missing location',
    ]);
    expect(problemsWithSession({ location: ' BW  Ost' })).toEqual([
      'session #1 (id s1…): location " BW  Ost" is not cleaned (extra spaces?)',
    ]);
    expect(problemsWithSession({ startedAt: 'nope' })).toEqual([
      'session #1 (id s1…): startedAt "nope" is not a valid time',
    ]);
    expect(problemsWithSession({ before: 2 })).toEqual([
      'session #1 (id s1…): before must be -1, 0, or 1 (got 2)',
    ]);
    expect(problemsWithSession({ after: 'hard' })).toEqual([
      'session #1 (id s1…): after must be -1, 0, or 1 (got "hard")',
    ]);
    expect(problemsWithSession({ extra: true })).toEqual([
      'session #1 (id s1…): unknown field "extra"',
    ]);
  });

  it('validates attempt fields, fixed per-activity outcomes, and tags', () => {
    expect(problemsWithAttempt({ activity: 'ice' })).toEqual([
      'session #1, attempt #1 (id a1…): unknown activity "ice"',
    ]);
    expect(problemsWithAttempt({ outcome: 'flashh' })).toEqual([
      'session #1, attempt #1 (id a1…): outcome "flashh" is not valid',
    ]);
    // onsight is only valid on route
    expect(problemsWithAttempt({ activity: 'boulder', outcome: 'onsight' })).toEqual([
      'session #1, attempt #1 (id a1…): outcome "onsight" is not valid',
    ]);
    expect(problemsWithAttempt({ activity: 'route', outcome: 'onsight' })).toEqual([]);
    expect(problemsWithAttempt({ angle: 40 })).toEqual([
      'session #1, attempt #1 (id a1…): angle must be text (got 40)',
    ]);
    expect(problemsWithAttempt({ grade: ' 6a ' })).toEqual([
      'session #1, attempt #1 (id a1…): grade " 6a " is not cleaned (extra spaces?)',
    ]);
    expect(problemsWithAttempt({ location: 'BW Ost' })).toEqual([
      'session #1, attempt #1 (id a1…): unknown field "location"',
    ]);
    expect(problemsWithAttempt({ toString: 'sneaky' })).toEqual([
      'session #1, attempt #1 (id a1…): unknown field "toString"',
    ]);
    expect(problemsWithAttempt({ tags: [] })).toEqual([
      'session #1, attempt #1 (id a1…): tags must not be empty (omit when empty)',
    ]);
    expect(problemsWithAttempt({ tags: ['Crimp'] })).toEqual([
      'session #1, attempt #1 (id a1…): tag "Crimp" is not normalised (expected "crimp")',
    ]);
    expect(problemsWithAttempt({ tags: ['crimp', 'crimp'] })).toEqual([
      'session #1, attempt #1 (id a1…): duplicate tag "crimp"',
    ]);
  });

  it('refuses duplicate session ids and duplicate attempt ids across sessions', () => {
    const s2 = { ...session, id: 's2', attempts: [{ ...attempt }] };
    expect(validateBackup(backup({ sessions: [session, { ...session, attempts: [] }] }))).toEqual([
      'session #2 (id s1…): duplicate id',
    ]);
    expect(validateBackup(backup({ sessions: [session, s2] }))).toEqual([
      'session #2, attempt #1 (id a1…): duplicate id',
    ]);
  });
});

describe('migrateV1ToV2 script', () => {
  it('groups consecutive same-day/same-location attempts and produces a valid clog 0.2.0 backup', () => {
    const v1 = {
      version: 'clog 0.1.0',
      exportedAt: '2026-12-27T18:00:00.000Z',
      outcomes: [
        { name: 'onsight', category: 'success' },
        { name: 'flash', category: 'success' },
        { name: 'send', category: 'success' },
        { name: 'bailed off', category: 'work' },
        { name: 'working', category: 'work' },
        { name: 'crimp', category: 'failure' },
        { name: 'swung off', category: 'failure' },
      ],
      attempts: [
        {
          id: 'a1',
          loggedAt: '2026-12-20T10:00:00.000Z',
          activity: 'boulder',
          location: 'BW Ost',
          grade: '5',
          outcome: 'flash',
        },
        {
          id: 'a2',
          loggedAt: '2026-12-20T10:20:00.000Z',
          activity: 'kilter',
          location: 'BW Ost',
          angle: '40',
          grade: 'v5',
          outcome: 'crimp',
        },
        {
          id: 'a3',
          loggedAt: '2026-12-20T10:40:00.000Z',
          activity: 'boulder',
          location: 'BW Ost',
          grade: '6',
          outcome: 'bailed off',
        },
        {
          id: 'a4',
          loggedAt: '2026-12-21T09:00:00.000Z',
          activity: 'route',
          location: 'BW Ost',
          grade: '6+',
          outcome: 'onsight',
        },
      ],
    };

    const v2 = migrateV1ToV2(v1, new Date('2026-12-27T20:00:00.000Z'));
    expect(validateBackup(v2)).toEqual([]);
    expect(v2.version).toBe('clog 0.2.0');
    expect(v2.sessions).toHaveLength(2);
    expect(v2.sessions[0].location).toBe('BW Ost');
    expect(v2.sessions[0].startedAt).toBe('2026-12-20T10:00:00.000Z');
    expect('before' in v2.sessions[0]).toBe(false);
    expect('after' in v2.sessions[0]).toBe(false);
    expect(v2.sessions[0].attempts).toEqual([
      {
        id: 'a1',
        loggedAt: '2026-12-20T10:00:00.000Z',
        activity: 'boulder',
        grade: '5',
        outcome: 'flash',
      },
      {
        id: 'a2',
        loggedAt: '2026-12-20T10:20:00.000Z',
        activity: 'kilter',
        angle: '40',
        grade: 'v5',
        outcome: 'fail',
        tags: ['crimp'],
      },
      {
        id: 'a3',
        loggedAt: '2026-12-20T10:40:00.000Z',
        activity: 'boulder',
        grade: '6',
        outcome: 'working',
      },
    ]);
    expect(v2.sessions[1].attempts[0].outcome).toBe('onsight');
  });
});

describe('backupFileName', () => {
  it('uses the UTC date', () => {
    expect(backupFileName(new Date('2026-12-27T23:30:00Z'))).toBe('clog_backup_2026-12-27.json');
  });
});
