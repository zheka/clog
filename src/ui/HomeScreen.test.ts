// @vitest-environment jsdom
/** UI tests: Home screen (periodization graph, recent sessions, new session, smart launch). */
import { describe, expect, it } from 'vitest';
import {
  $,
  attempt,
  q,
  session,
  start,
  storedSessions,
  texts,
  type,
  useAppTestSetup,
} from './test-app';

useAppTestSetup();

describe('Home screen', () => {
  it('shows empty state on a fresh install and opens a draft Session screen on +', async () => {
    await start(undefined);
    expect($('homeScreen')).not.toBeNull();
    expect(q('.empty-state').textContent).toContain('No sessions logged yet.');

    $('newSessionBtn').click();
    expect($('sessionScreen')).not.toBeNull();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);
    expect($<HTMLButtonElement>('newAttemptBtn').disabled).toBe(true);
    expect(storedSessions()).toEqual([]); // draft not yet persisted

    type('sessionLocationInput', 'BW Ost');
    expect(storedSessions()).toHaveLength(1);
    expect(storedSessions()[0].location).toBe('BW Ost');
    expect($<HTMLButtonElement>('newAttemptBtn').disabled).toBe(false);
  });

  it('shows periodization graph with 4w/8w/all toggle, top hard tags, and flat newest-first sessions', async () => {
    const oldSess = session({
      id: 's-old',
      startedAt: '2026-10-28T10:00:00Z',
      location: 'Old Gym',
      after: -1,
      attempts: [
        attempt({
          id: 'a-old',
          loggedAt: '2026-10-28T10:20:00Z',
          outcome: 'fail',
          hard: ['pumped'],
        }),
      ],
    });
    const recentSess = session({
      id: 's-recent',
      startedAt: '2026-12-26T10:00:00Z',
      location: 'BW Ost',
      after: 1,
      attempts: [
        attempt({ id: 'a1', loggedAt: '2026-12-26T10:10:00Z', outcome: 'flash' }),
        attempt({ id: 'a2', loggedAt: '2026-12-26T10:30:00Z', outcome: 'fail', hard: ['crimp'] }),
      ],
    });
    const unfinishedSess = session({
      id: 's-unfin',
      startedAt: '2026-12-27T06:00:00Z', // > 4h before NOW (12:00Z), so opens on Home
      location: 'Home Wall',
      attempts: [
        attempt({
          id: 'a3',
          loggedAt: '2026-12-27T06:15:00Z',
          activity: 'kilter',
          angle: '40',
          grade: 'v5',
          outcome: 'send',
          hard: ['crimp'],
        }),
      ],
    });

    await start([oldSess, recentSess, unfinishedSess]);

    // Flat newest-first order
    expect(texts('.session-row-location')).toEqual(['Home Wall', 'BW Ost', 'Old Gym']);
    // `after` shown only when set
    const rows = document.querySelectorAll('.session-row');
    expect(rows[0].querySelector('.after-badge')).toBeNull();
    expect(rows[0].classList.contains('unfinished')).toBe(true);
    expect(rows[1].querySelector('.after-badge')!.textContent).toBe('hard');
    expect(rows[2].querySelector('.after-badge')!.textContent).toBe('easy');

    // Graph defaults to 4w (excludes Oct 28 session)
    expect(document.querySelectorAll('.svg-intensity-dot')).toHaveLength(2);
    expect(document.querySelectorAll('.svg-volume-bar')).toHaveLength(2);
    expect($('periodHardTags').textContent).toContain('crimp 2');
    expect($('periodHardTags').textContent).not.toContain('pumped');

    // Switching to `all` includes Oct 28
    q('[data-range="all"]').click();
    expect(document.querySelectorAll('.svg-intensity-dot')).toHaveLength(3);
    expect($('periodHardTags').textContent).toContain('pumped 1');
  });

  it('prefills new session location from previous session and opens Session screen expanded', async () => {
    await start([session({ location: 'BW Ost' })]);
    $('newSessionBtn').click();
    expect($('sessionScreen')).not.toBeNull();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);
    expect($<HTMLInputElement>('sessionLocationInput').value).toBe('BW Ost');
    expect(storedSessions()).toHaveLength(2);
  });

  it('smart launch: opens directly on Session screen when latest session is active', async () => {
    const active = session({
      id: 's-active',
      startedAt: '2026-12-27T11:00:00.000Z', // 1h before NOW, no `after`
      location: 'BW Ost',
      attempts: [],
    });
    await start([active]);
    expect($('sessionScreen')).not.toBeNull();
    expect($('homeScreen')).toBeNull();
    expect($('sessionHeaderTitle').textContent).toContain('BW Ost');
    // Existing session starts with details collapsed
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(true);
  });

  it('smart launch: opens on Home when latest session has `after` set', async () => {
    const closed = session({
      id: 's-closed',
      startedAt: '2026-12-27T11:30:00.000Z',
      location: 'BW Ost',
      after: 0,
      attempts: [],
    });
    await start([closed]);
    expect($('homeScreen')).not.toBeNull();
    expect($('sessionScreen')).toBeNull();
  });
});
