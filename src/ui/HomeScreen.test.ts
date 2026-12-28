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

  it('shows periodization graph with 4w/8w/all toggle, top tags, and flat newest-first sessions', async () => {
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
          tags: ['pumped'],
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
        attempt({ id: 'a2', loggedAt: '2026-12-26T10:30:00Z', outcome: 'fail', tags: ['crimp'] }),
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
          tags: ['crimp'],
        }),
      ],
    });

    await start([oldSess, recentSess, unfinishedSess]);

    // Flat newest-first order
    expect(texts('.session-row-location')).toEqual(['Home Wall', 'BW Ost', 'Old Gym']);
    // `after` shown only when set
    const rows = document.querySelectorAll('.session-row');
    expect(rows[0].querySelector('.after-badge')).toBeNull();
    expect(rows[1].querySelector('.after-badge')!.textContent).toBe('hard');
    expect(rows[2].querySelector('.after-badge')!.textContent).toBe('easy');

    // Graph defaults to 4w (excludes Oct 28 session): intensity dots, zone-stacked volume bars, non-zero zone split
    expect(document.querySelectorAll('.svg-zone-band')).toHaveLength(4);
    expect(document.querySelectorAll('.svg-intensity-dot')).toHaveLength(2);
    expect(document.querySelectorAll('.svg-volume-bar')).toHaveLength(2);
    expect($('windowVolumeSplit')).not.toBeNull();
    expect($('windowVolumeSplit').textContent).toBe('Capacity 100%');
    expect($('periodTags').textContent).toContain('crimp 2');
    expect($('periodTags').textContent).not.toContain('Top tags');
    expect($('periodTags').textContent).not.toContain('pumped');
    // Boulder/kilter rows omit redundant `vol` next to `tries`
    expect(rows[0].querySelector('.session-row-meta')!.textContent).not.toContain('vol ');

    // Switching to `all` includes Oct 28 and breaks the line across the >10d gap
    q('[data-range="all"]').click();
    expect(document.querySelectorAll('.svg-intensity-dot')).toHaveLength(3);
    expect(document.querySelectorAll('.svg-volume-bar')).toHaveLength(3);
    expect(document.querySelectorAll('.svg-intensity-line')).toHaveLength(1);
    expect($('periodTags').textContent).toContain('pumped 1');
  });

  it('renders peak stems, hollow projecting dots, and 8-week median volume line on the Home graph', async () => {
    const s1 = session({
      id: 's1',
      startedAt: '2026-12-05T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        attempt({ id: 'a1', loggedAt: '2026-12-05T10:05:00Z', grade: '5', outcome: 'flash' }),
        attempt({ id: 'a2', loggedAt: '2026-12-05T10:15:00Z', grade: '5', outcome: 'flash' }),
        attempt({ id: 'a3', loggedAt: '2026-12-05T10:25:00Z', grade: '7', outcome: 'fail' }),
        attempt({ id: 'a4', loggedAt: '2026-12-05T10:35:00Z', grade: '7', outcome: 'fail' }),
      ],
    });
    const s2 = session({
      id: 's2',
      startedAt: '2026-12-12T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        attempt({ id: 'a5', loggedAt: '2026-12-12T10:05:00Z', grade: '6', outcome: 'send' }),
        attempt({ id: 'a6', loggedAt: '2026-12-12T10:15:00Z', grade: '7', outcome: 'fail' }),
        attempt({ id: 'a7', loggedAt: '2026-12-12T10:25:00Z', grade: '7', outcome: 'send' }),
      ],
    });
    const s3 = session({
      id: 's3',
      startedAt: '2026-12-20T10:00:00Z',
      location: 'BW Ost',
      attempts: [
        attempt({ id: 'a8', loggedAt: '2026-12-20T10:05:00Z', grade: '7', outcome: 'fail' }),
        attempt({ id: 'a9', loggedAt: '2026-12-20T10:15:00Z', grade: '8', outcome: 'fail' }),
        attempt({ id: 'a10', loggedAt: '2026-12-20T10:25:00Z', grade: '8', outcome: 'fail' }),
      ],
    });

    await start([s1, s2, s3]);
    // 3 sessions in 8w -> dashed median volume reference line rendered
    expect(document.querySelector('.svg-median-line')).not.toBeNull();
    // Mixed-grade sessions produce vertical stems up to top-25% Peak
    expect(document.querySelectorAll('.svg-peak-stem').length).toBeGreaterThanOrEqual(1);
    // Projecting session (s3: 0% sends, Peak >= 100%) renders as a hollow ring
    const projDot = q('.svg-intensity-dot[data-point-session="s3"]');
    expect(projDot.classList.contains('projecting')).toBe(true);
    expect(projDot.classList.contains('mode-project')).toBe(true);
    // Sending strength session (s2) is solid (not projecting)
    const sendDot = q('.svg-intensity-dot[data-point-session="s2"]');
    expect(sendDot.classList.contains('projecting')).toBe(false);
  });

  it('prefills new session location from previous session and opens Session screen expanded', async () => {
    await start([session({ location: 'BW Ost' })]);
    $('newSessionBtn').click();
    expect($('sessionScreen')).not.toBeNull();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);
    expect($<HTMLInputElement>('sessionLocationInput').value).toBe('BW Ost');
    expect(storedSessions()).toHaveLength(2);
  });

  it('refreshes before creating a new session so it prefills a location saved in another window', async () => {
    const s1 = session({
      id: 's1',
      startedAt: '2026-12-25T10:00:00Z',
      location: 'BW Ost',
      attempts: [],
    });
    const s2 = session({
      id: 's2',
      startedAt: '2026-12-26T10:00:00Z',
      location: 'Home Wall',
      attempts: [],
    });
    await start([s1]);
    localStorage.setItem('clog', JSON.stringify({ version: 'clog 0.2.0', sessions: [s1, s2] }));

    $('newSessionBtn').click();
    expect($<HTMLInputElement>('sessionLocationInput').value).toBe('Home Wall');
    expect(storedSessions()).toHaveLength(3);
    expect(storedSessions()[2].location).toBe('Home Wall');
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
