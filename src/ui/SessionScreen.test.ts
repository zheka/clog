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
    expect($('sessionDetailsSummary').textContent).toContain('BW Ost');
    expect($('sessionDetailsSummary').textContent).toContain('ok → normal');

    // Expand details
    $('sessionDetailsHeader').click();
    expect($('sessionDetailsBody').classList.contains('hidden')).toBe(false);

    // Location chip updates location
    clickChip('sessionLocationChips', 'Home Wall');
    expect(storedSessions()[1].location).toBe('Home Wall');

    // Toggle Before: tap strong (1), then tap again to clear
    q('#beforeRating [data-rating="1"]').click();
    expect(storedSessions()[1].before).toBe(1);
    q('#beforeRating [data-rating="1"]').click();
    expect(storedSessions()[1].before).toBeUndefined();

    // Toggle After: tap normal (0) which is already active -> clears
    q('#afterRating [data-rating="0"]').click();
    expect(storedSessions()[1].after).toBeUndefined();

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

    // Single-activity session: no activity badge on cards
    q('[data-session-id="s-single"]').click();
    expect(document.querySelectorAll('.activity-badge')).toHaveLength(0);
    expect($('sessionStats').textContent).toContain('2 tries');
    expect($('sessionStats').textContent).toContain('of max');
    expect($('sessionStats').textContent).toContain('30m');
    expect($('gradeSpread').textContent).toContain('5 (1/1) · 6 (0/1)');
    expect($('sessionTags').textContent).toContain('crimp 1');
    // Attempts listed newest first
    expect(
      [...document.querySelectorAll('.attempt-card')].map((e) => e.getAttribute('data-attempt-id')),
    ).toEqual(['a2', 'a1']);

    // Mixed-activity session: activity badge shown on cards
    $('backToHomeBtn').click();
    q('[data-session-id="s-mixed"]').click();
    expect(texts('.activity-badge')).toEqual(['kilter', 'boulder']);
    expect($('gradeSpread').textContent).toContain('boulder');
    expect($('gradeSpread').textContent).toContain('kilter');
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
    expect($('sessionDetailsSummary').textContent).toContain('BW Ost');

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
});
