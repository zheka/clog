import { describe, expect, it } from 'vitest';
import {
  config,
  findActivity,
  findOutcome,
  outcomeCategory,
  validateConfig,
  type AppConfig,
} from './config';

describe('config', () => {
  it('is valid', () => {
    expect(validateConfig(config)).toEqual([]);
  });

  it('finds activities and outcomes by name', () => {
    expect(findActivity('kilter')?.fields).toEqual(['angle', 'grade']);
    expect(findActivity('route')?.outcomes).toContain('onsight');
    expect(findActivity('boulder')?.outcomes).not.toContain('onsight');
    expect(findActivity('nope')).toBeUndefined();
    expect(findOutcome('flash')?.category).toBe('success');
    expect(outcomeCategory('fail')).toBe('failure');
    expect(outcomeCategory('unknown')).toBe('work');
  });
});

describe('validateConfig', () => {
  const base: AppConfig = {
    fields: { grade: {} },
    outcomes: [
      { name: 'flash', category: 'success' },
      { name: 'fail', category: 'failure' },
    ],
    activities: [{ name: 'boulder', fields: ['grade'], outcomes: ['flash', 'fail'] }],
    sameSessionHours: 2,
    maxChips: 8,
  };
  const problems = (patch: Partial<AppConfig>) => validateConfig({ ...base, ...patch });

  it('rejects reserved and badly formed field names', () => {
    expect(problems({ fields: { grade: {}, location: {} } })).toEqual([
      'field "location": name is reserved',
    ]);
    expect(problems({ fields: { grade: {}, tags: {} } })).toEqual([
      'field "tags": name is reserved',
    ]);
    expect(problems({ fields: { grade: {}, updatedAt: {} } })).toHaveLength(2);
    expect(problems({ fields: { grade: {}, '2nd': {} } })).toHaveLength(1);
  });

  it('rejects invalid, duplicate, or missing outcomes', () => {
    expect(problems({ outcomes: [] })).toContain('no outcomes');
    expect(
      problems({
        outcomes: [
          { name: 'Flash', category: 'success' },
          { name: 'fail', category: 'failure' },
        ],
      }),
    ).toContain('outcome "Flash": name must be normalised (lowercase, single spaces)');
    expect(
      problems({
        outcomes: [
          { name: 'flash', category: 'success' },
          { name: 'flash', category: 'failure' },
        ],
      }),
    ).toContain('outcome "flash": duplicate name');
  });

  it('rejects undefined, repeated and duplicate activity fields and outcomes', () => {
    expect(
      problems({
        activities: [{ name: 'boulder', fields: ['grade', 'angle'], outcomes: ['flash'] }],
      }),
    ).toEqual(['activity "boulder": field "angle" is not defined']);
    expect(
      problems({
        activities: [{ name: 'boulder', fields: ['toString'], outcomes: ['flash'] }],
      }),
    ).toEqual(['activity "boulder": field "toString" is not defined']);
    expect(
      problems({
        activities: [{ name: 'boulder', fields: ['grade', 'grade'], outcomes: ['flash'] }],
      }),
    ).toEqual(['activity "boulder": field "grade" listed twice']);
    expect(
      problems({
        activities: [{ name: 'boulder', fields: ['grade'], outcomes: ['flash', 'nope'] }],
      }),
    ).toEqual(['activity "boulder": outcome "nope" is not defined']);
    expect(
      problems({
        activities: [{ name: 'boulder', fields: ['grade'], outcomes: ['flash', 'flash'] }],
      }),
    ).toEqual(['activity "boulder": outcome "flash" listed twice']);
    expect(
      problems({
        activities: [
          { name: 'boulder', fields: [], outcomes: ['flash'] },
          { name: 'boulder', fields: [], outcomes: ['flash'] },
        ],
      }),
    ).toEqual(['activity "boulder": duplicate name']);
  });

  it('requires normalised activity names, at least one activity, and positive constants', () => {
    expect(
      problems({ activities: [{ name: 'Boulder', fields: [], outcomes: ['flash'] }] }),
    ).toHaveLength(1);
    expect(problems({ activities: [] })).toEqual(['no activities']);
    expect(problems({ sameSessionHours: 0 })).toEqual(['sameSessionHours must be positive']);
    expect(problems({ maxChips: 0 })).toEqual(['maxChips must be at least 1']);
  });
});
