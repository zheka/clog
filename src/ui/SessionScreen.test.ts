// @vitest-environment jsdom
/** UI tests: Session screen (details, ratings, delete, live stats, attempts list). */
import { describe, expect, it, vi } from 'vitest';
import {
  $,
  alertMock,
  attempt,
  clickChip,
  q,
  session,
  start,
  storedSessions,
  texts,
  type,
  useAppTestSetup,
} from './test-app';

useAppTestSetup();

describe('Session screen', () => {
  it('opens an existing session collapsed, edits location/ratings with second-tap clear, and navigates back', async () => {
    await start([
      session({
        id: 's-old',
        startedAt: '2026-12-20T10:00:00Z',
        location: 'Home Wall',
        attempts: [],
      }),
      session({
        id: 's-cur',
        startedAt: '2026-12-26T10:00:00Z',
        location: 'BW Ost',
        before: 0,
        after: 0,
      }),
    ]);

    q('[data-session-id="s-cur"]').click();
    expect($('sessionScreen')).not.toBeNull();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(true);
    expect($('sessionHeaderTitle').textContent).toMatch(/Dec 26 · BW Ost$/);
    expect($('sessionDetailsSummary').textContent).toContain('ok → normal');

    // Expand details
    $('sessionDetailsHeader').click();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);

    // Edit session date & time -> updates stored startedAt, header, and chronological order
    const dtInput = $<HTMLInputElement>('sessionStartedAtInput');
    dtInput.value = '2026-12-18T14:30';
    dtInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('sessionHeaderTitle').textContent).toMatch(/Dec 18 · BW Ost$/);
    expect(storedSessions()[0].id).toBe('s-cur');
    expect(storedSessions()[1].id).toBe('s-old');

    // Location chip updates location
    clickChip('sessionLocationChips', 'Home Wall');
    expect(storedSessions()[0].location).toBe('Home Wall');

    // Toggle Before: tap strong (1), then tap again to clear
    q('#beforeRating [data-rating="1"]').click();
    expect(storedSessions()[0].before).toBe(1);
    q('#beforeRating [data-rating="1"]').click();
    expect(storedSessions()[0].before).toBeUndefined();

    // Toggle After: tap normal (0) which is already active -> clears
    q('#afterRating [data-rating="0"]').click();
    expect(storedSessions()[0].after).toBeUndefined();

    // Clearing location input disables + and keeps details open
    type('sessionLocationInput', '');
    expect($<HTMLButtonElement>('newAttemptBtn').disabled).toBe(true);
    $('sessionDetailsHeader').click();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);

    // Back to Home
    $('backToHomeBtn').click();
    expect($('homeScreen')).not.toBeNull();
  });

  it('shows live session stats, grade spread, tags, and activity badge only on mixed sessions', async () => {
    const single = session({
      id: 's-single',
      startedAt: '2026-12-26T10:00:00Z',
      attempts: [
        attempt({
          id: 'a1',
          loggedAt: '2026-12-26T10:00:00Z',
          activity: 'boulder',
          grade: '5',
          outcome: 'flash',
        }),
        attempt({
          id: 'a2',
          loggedAt: '2026-12-26T10:30:00Z',
          activity: 'boulder',
          grade: '6',
          outcome: 'fail',
          tags: ['crimp'],
        }),
      ],
    });
    const mixed = session({
      id: 's-mixed',
      startedAt: '2026-12-25T10:00:00Z',
      attempts: [
        attempt({
          id: 'a3',
          loggedAt: '2026-12-25T10:00:00Z',
          activity: 'boulder',
          grade: '6',
          outcome: 'send',
        }),
        attempt({
          id: 'a4',
          loggedAt: '2026-12-25T10:20:00Z',
          activity: 'kilter',
          angle: '40',
          grade: 'v5',
          outcome: 'fail',
          tags: ['body tension'],
        }),
      ],
    });

    await start([mixed, single]);

    // Single-activity completed session: no activity badge on cards or grade spread, compass with inline grades, text-only outcome mix
    q('[data-session-id="s-single"]').click();
    expect(document.querySelectorAll('.activity-badge')).toHaveLength(0);
    expect($('sessionStats').textContent).toContain('2 tries');
    expect($('sessionStats').textContent).toContain('peak');
    expect($('sessionStats').textContent).toContain('30m');
    expect($('sessionCompassSvg')).not.toBeNull();
    expect(document.querySelectorAll('.compass-box')).toHaveLength(4);
    expect(document.querySelectorAll('.compass-box-grade')).toHaveLength(4);
    expect($('blockHints')).toBeNull(); // completed session omits live hints
    expect($('sessionZoneSummary')).toBeNull();
    expect($('gymGradeGuide')).toBeNull();
    expect(document.querySelector('#sessionStats .outcome-mix-bar')).toBeNull();
    expect($('sessionStats').textContent).toContain('flash 1');
    expect($('sessionStats').textContent).not.toContain('onsight/flash');
    expect(document.querySelectorAll('.grade-spread-activity')).toHaveLength(0);
    expect(texts('.grade-spread-pill')).toEqual(['5 (1/1)', '6 (0/1)']);
    expect($('sessionTags').textContent).toContain('crimp 1');
    // Attempts listed newest first
    expect(
      [...document.querySelectorAll('.attempt-card')].map((e) => e.getAttribute('data-attempt-id')),
    ).toEqual(['a2', 'a1']);

    // Mixed-activity session: activity badge shown on cards and grade spread
    $('backToHomeBtn').click();
    q('[data-session-id="s-mixed"]').click();
    expect(texts('.activity-badge')).toEqual(['kilter', 'boulder']);
    expect(texts('.grade-spread-activity')).toEqual(['boulder', 'kilter']);
  });

  it('shows live 4-row block hints & NOW compass marker on active sessions (scaling routes ÷ 3) and inferred color grade order', async () => {
    // Active route session (started 1h before NOW, no `after`)
    const activeRoute = session({
      id: 's-active-route',
      startedAt: '2026-12-27T11:00:00Z',
      location: 'TK',
      attempts: [
        attempt({
          id: 'r1',
          loggedAt: '2026-12-27T11:05:00Z',
          activity: 'route',
          grade: '6+',
          outcome: 'onsight',
        }),
        attempt({
          id: 'r2',
          loggedAt: '2026-12-27T11:20:00Z',
          activity: 'route',
          grade: '7-',
          outcome: 'onsight',
        }),
      ],
    });

    await start([activeRoute]);
    // Smart-launches directly into the active route session
    expect($('sessionScreen')).not.toBeNull();
    expect(document.querySelector('.compass-now-halo')).not.toBeNull();
    expect($('sessionCompassSvg').textContent).not.toContain('NOW');
    expect($('blockHints')).not.toBeNull();
    expect(document.querySelectorAll('.block-hint-row')).toHaveLength(4);
    expect($('blockHints').textContent).toMatch(/routes?/);
    expect($('sessionStats').textContent).toContain('onsight 2');

    // Setting `after` closes the session and hides live hints (grades stay inside Compass boxes)
    $('sessionDetailsHeader').click();
    q('#afterRating [data-rating="0"]').click();
    expect($('blockHints')).toBeNull();
    expect(document.querySelectorAll('.compass-box-grade')).toHaveLength(4);

    // Pure color gym: grade spread uses inferred color order instead of alphabetical
    const colorSession = session({
      id: 's-color',
      startedAt: '2026-12-26T10:00:00Z',
      location: 'Color Gym',
      after: 0,
      attempts: [
        attempt({
          id: 'c1',
          loggedAt: '2026-12-26T10:05:00Z',
          grade: 'yellow',
          outcome: 'flash',
        }),
        attempt({
          id: 'c2',
          loggedAt: '2026-12-26T10:15:00Z',
          grade: 'brown',
          outcome: 'send',
        }),
        attempt({
          id: 'c3',
          loggedAt: '2026-12-26T10:25:00Z',
          grade: 'black',
          outcome: 'fail',
        }),
      ],
    });
    await start([colorSession]);
    q('[data-session-id="s-color"]').click();
    expect(texts('.grade-spread-pill')).toEqual(['yellow (1/1)', 'brown (1/1)', 'black (0/1)']);
  });

  it('deletes a session with two-tap confirmation and returns to Home', async () => {
    await start([session({ id: 's1' })]);
    q('[data-session-id="s1"]').click();
    $('sessionDetailsHeader').click();

    const del = $('deleteSessionBtn');
    del.click();
    expect(del.textContent).toBe('Tap again to delete');
    expect(storedSessions()).toHaveLength(1);

    del.click();
    expect(storedSessions()).toEqual([]);
    expect($('homeScreen')).not.toBeNull();
  });

  it('reverts location UI cleanly when saving a location change fails', async () => {
    await start([
      session({
        id: 's-old',
        startedAt: '2026-12-20T10:00:00Z',
        location: 'Home Wall',
        attempts: [],
      }),
      session({
        id: 's-cur',
        startedAt: '2026-12-26T10:00:00Z',
        location: 'BW Ost',
        attempts: [],
      }),
    ]);

    q('[data-session-id="s-cur"]').click();
    $('sessionDetailsHeader').click();

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    clickChip('sessionLocationChips', 'Home Wall');
    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('Quota exceeded'));
    expect($<HTMLInputElement>('sessionLocationInput').value).toBe('BW Ost');
    expect($('sessionHeaderTitle').textContent).toContain('BW Ost');

    type('sessionLocationInput', 'Crag');
    expect($<HTMLInputElement>('sessionLocationInput').value).toBe('BW Ost');
    setItem.mockRestore();
  });

  it('returns to Home if a session opened from Home is deleted in another window', async () => {
    await start([
      session({
        id: 's-old',
        startedAt: '2026-12-20T10:00:00Z',
        location: 'BW Ost',
        attempts: [],
      }),
    ]);

    expect($('homeScreen')).not.toBeNull();
    q('[data-session-id="s-old"]').click();
    expect($('sessionScreen')).not.toBeNull();

    localStorage.setItem('clog', JSON.stringify({ version: 'clog 0.2.0', sessions: [] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'clog' }));

    expect($('homeScreen')).not.toBeNull();
    expect($('sessionScreen')).toBeNull();
  });

  it('closes AttemptSheet on swipe back, then returns to Home on the next swipe back', async () => {
    await start([session({ id: 's1', startedAt: '2026-12-26T10:00:00Z', location: 'BW Ost' })]);
    expect($('homeScreen')).not.toBeNull();

    // Home -> existing session -> open AttemptSheet -> first swipe back closes sheet, stays on Session
    q('[data-session-id="s1"]').click();
    expect($('sessionScreen')).not.toBeNull();
    $('newAttemptBtn').click();
    expect($('attemptSheet').classList.contains('active')).toBe(true);

    window.history.back();
    await vi.waitFor(() => expect($('attemptSheet').classList.contains('active')).toBe(false));
    expect($('sessionScreen')).not.toBeNull();
    expect($('homeScreen')).toBeNull();

    // Second swipe back returns to Home
    window.history.back();
    await vi.waitFor(() => expect($('homeScreen')).not.toBeNull());
    expect($('sessionScreen')).toBeNull();
    expect(window.history.state).toEqual({ clogScreen: 'home' });

    // Home -> new session -> swipe back returns Home
    $('newSessionBtn').click();
    expect($('sessionScreen')).not.toBeNull();
    window.history.back();
    await vi.waitFor(() => expect($('homeScreen')).not.toBeNull());
    expect($('sessionScreen')).toBeNull();

    // Fresh install draft -> promote by typing location -> swipe back returns Home, forward reopens
    await start(undefined);
    $('newSessionBtn').click();
    type('sessionLocationInput', 'Crag');
    const createdId = storedSessions()[0].id;
    window.history.back();
    await vi.waitFor(() => expect($('homeScreen')).not.toBeNull());
    expect(texts('.session-row-location')).toEqual(['Crag']);

    window.history.forward();
    await vi.waitFor(() => expect($('sessionScreen')).not.toBeNull());
    expect(window.history.state).toMatchObject({ clogScreen: 'session', sessionId: createdId });
  });

  it('keeps browser history in sync across in-app back, rapid re-open, and smart launch', async () => {
    await start([
      session({ id: 's1', startedAt: '2026-12-25T10:00:00Z', location: 'Gym A', attempts: [] }),
      session({ id: 's2', startedAt: '2026-12-26T10:00:00Z', location: 'Gym B', attempts: [] }),
    ]);

    // Open s1, tap in-app Back, immediately open s2 before popstate settles -> swipe back still goes Home
    q('[data-session-id="s1"]').click();
    $('backToHomeBtn').click();
    q('[data-session-id="s2"]').click();
    await vi.waitFor(() =>
      expect(window.history.state).toMatchObject({ clogScreen: 'session', sessionId: 's2' }),
    );
    expect($('sessionScreen')).not.toBeNull();

    window.history.back();
    await vi.waitFor(() => expect($('homeScreen')).not.toBeNull());
    expect(window.history.state).toEqual({ clogScreen: 'home' });

    // Smart launch into active session: tapping ← does not call history.back() (would close the app)
    await start([
      session({
        id: 's-active',
        startedAt: '2026-12-27T11:00:00Z',
        location: 'BW Ost',
        attempts: [],
      }),
    ]);
    expect($('sessionScreen')).not.toBeNull();
    const backSpy = vi.spyOn(window.history, 'back');
    $('backToHomeBtn').click();
    expect($('homeScreen')).not.toBeNull();
    expect(backSpy).not.toHaveBeenCalled();
    backSpy.mockRestore();

    // After returning to Home from smart launch, opening a session and swiping back returns Home
    q('[data-session-id="s-active"]').click();
    expect($('sessionScreen')).not.toBeNull();
    window.history.back();
    await vi.waitFor(() => expect($('homeScreen')).not.toBeNull());
  });

  it('bounces back to Home if browser forward navigates to a deleted session', async () => {
    await start([session({ id: 's1', startedAt: '2026-12-26T10:00:00Z', attempts: [] })]);
    q('[data-session-id="s1"]').click();
    $('sessionDetailsHeader').click();
    $('deleteSessionBtn').click();
    $('deleteSessionBtn').click();
    await vi.waitFor(() => expect(window.history.state).toEqual({ clogScreen: 'home' }));
    expect($('homeScreen')).not.toBeNull();

    let pops = 0;
    const onPop = () => pops++;
    window.addEventListener('popstate', onPop);
    try {
      window.history.forward();
      await vi.waitFor(() => expect(pops).toBe(2));
    } finally {
      window.removeEventListener('popstate', onPop);
    }
    expect(window.history.state).toEqual({ clogScreen: 'home' });
    expect($('homeScreen')).not.toBeNull();
    expect($('sessionScreen')).toBeNull();
  });
});
