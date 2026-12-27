import { describe, expect, it } from 'vitest';
import { createAttempt, getField, normalizeHardTags, sortByTime, withChanges } from './attempt';
import { makeAttempt } from './test-helpers';

describe('createAttempt', () => {
  it('creates an attempt with id, timestamp, activity fields, outcome, and optional hard tags', () => {
    const now = new Date('2026-12-27T11:40:12.000Z');
    const a = createAttempt(
      {
        activity: 'kilter',
        fields: { angle: '40', grade: 'v5' },
        outcome: 'send',
        hard: [' Crimp ', 'Body  Tension', 'crimp'],
      },
      now,
    );
    expect(a).toEqual({
      id: expect.any(String),
      loggedAt: '2026-12-27T11:40:12.000Z',
      activity: 'kilter',
      angle: '40',
      grade: 'v5',
      outcome: 'send',
      hard: ['crimp', 'body tension'],
    });
  });

  it('omits hard when empty and omits empty activity fields', () => {
    const a = createAttempt({
      activity: 'boulder',
      fields: { grade: '6', angle: '' },
      outcome: 'flash',
      hard: ['  '],
    });
    expect('hard' in a).toBe(false);
    expect('angle' in a).toBe(false);
    expect(getField(a, 'grade')).toBe('6');
    expect(getField(a, 'angle')).toBe('');
  });
});

describe('withChanges', () => {
  it('keeps id and loggedAt, drops fields of the previous activity, and preserves unlisted fields', () => {
    const original = makeAttempt({
      activity: 'kilter',
      angle: '40',
      grade: 'v5',
      style: 'lead', // not listed for kilter
      hard: ['crimp'],
    });
    const updated = withChanges(original, {
      activity: 'boulder',
      fields: { grade: '6' },
      outcome: 'fail',
      hard: ['power'],
    });
    expect(updated).toEqual({
      id: original.id,
      loggedAt: original.loggedAt,
      activity: 'boulder',
      style: 'lead',
      grade: '6',
      outcome: 'fail',
      hard: ['power'],
    });
    expect('angle' in updated).toBe(false);
  });

  it('drops hard when cleared', () => {
    const original = makeAttempt({ hard: ['crimp'] });
    const updated = withChanges(original, {
      activity: 'boulder',
      fields: { grade: 'v4' },
      outcome: 'flash',
      hard: [],
    });
    expect('hard' in updated).toBe(false);
  });
});

describe('normalizeHardTags & sortByTime', () => {
  it('normalises and deduplicates hard tags', () => {
    expect(normalizeHardTags(['Crimp', '  crimp ', '', 'Body  Tension'])).toEqual([
      'crimp',
      'body tension',
    ]);
    expect(normalizeHardTags(undefined)).toEqual([]);
  });

  it('sorts oldest first without mutating', () => {
    const a = makeAttempt({ loggedAt: '2026-12-27T12:00:00Z' });
    const b = makeAttempt({ loggedAt: '2026-12-27T10:00:00Z' });
    const list = [a, b];
    expect(sortByTime(list)).toEqual([b, a]);
    expect(list).toEqual([a, b]);
  });
});
