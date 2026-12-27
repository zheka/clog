import { describe, expect, it } from 'vitest';
import {
  fieldCandidates,
  hardTagCandidates,
  locationCandidates,
  rankByQuery,
  suggestFieldValues,
  suggestHardTags,
  suggestLocations,
} from './suggestions';
import { makeAttempt, makeSession } from './test-helpers';

describe('rankByQuery', () => {
  it('ranks starts-with, then contains, then rest (with backfill)', () => {
    expect(rankByQuery(['v4', '6a', '6a+', 'v6'], '6')).toEqual(['6a', '6a+', 'v6', 'v4']);
    expect(rankByQuery(['v4', '6a', '6a+', 'v6'], '6', false)).toEqual(['6a', '6a+', 'v6']);
    expect(rankByQuery(['v4', '6a'], '')).toEqual(['v4', '6a']);
  });
});

describe('locationCandidates / suggestLocations', () => {
  it('returns distinct locations most recent first, keeping case', () => {
    const sessions = [
      makeSession({ location: 'BW Ost' }),
      makeSession({ location: 'bw ost' }),
      makeSession({ location: 'Home Wall' }),
      makeSession({ location: 'BW Ost' }),
    ];
    expect(locationCandidates(sessions)).toEqual(['BW Ost', 'Home Wall', 'bw ost']);
    expect(suggestLocations(sessions, 'home', 8)).toEqual(['Home Wall', 'BW Ost', 'bw ost']);
  });
});

describe('fieldCandidates / suggestFieldValues', () => {
  const sessions = [
    makeSession({
      location: 'Other Gym',
      attempts: [
        makeAttempt({ id: 'a1', activity: 'boulder', grade: '5' }),
        makeAttempt({ id: 'a2', activity: 'route', grade: '7a' }),
      ],
    }),
    makeSession({
      location: 'BW Ost',
      attempts: [
        makeAttempt({ id: 'a3', activity: 'boulder', grade: '6' }),
        makeAttempt({ id: 'a4', activity: 'boulder', grade: '7' }),
      ],
    }),
  ];

  it('orders by pool: same activity+location, same activity, all activities', () => {
    expect(fieldCandidates(sessions, 'grade', { activity: 'boulder', location: 'BW Ost' })).toEqual(
      ['7', '6', '5', '7a'],
    );
  });

  it('excludes the edited attempt id', () => {
    expect(
      suggestFieldValues(
        sessions,
        'grade',
        '',
        { activity: 'boulder', location: 'BW Ost' },
        'a4',
        8,
      ),
    ).toEqual(['6', '5', '7a']);
  });
});

describe('hardTagCandidates / suggestHardTags', () => {
  const sessions = [
    makeSession({
      attempts: [
        makeAttempt({ activity: 'route', hard: ['pumped'] }),
        makeAttempt({ activity: 'boulder', hard: ['crimp', 'power'] }),
        makeAttempt({ activity: 'boulder', hard: ['body tension'] }),
      ],
    }),
  ];

  it('derives tags by recency: same activity first, then any activity', () => {
    expect(hardTagCandidates(sessions, 'boulder')).toEqual([
      'body tension',
      'crimp',
      'power',
      'pumped',
    ]);
  });

  it('keeps selected tags at front and filters unselected with no backfill', () => {
    expect(suggestHardTags(sessions, 'boulder', '', ['power'], 3)).toEqual([
      'power',
      'body tension',
      'crimp',
    ]);
    expect(suggestHardTags(sessions, 'boulder', 'pu', ['power'], 8)).toEqual(['power', 'pumped']);
    expect(suggestHardTags(sessions, 'boulder', 'zzz', ['power'], 8)).toEqual(['power']);
  });
});
