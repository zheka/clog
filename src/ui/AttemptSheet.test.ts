// @vitest-environment jsdom
/** UI tests: AttemptSheet (Kind bar, prefill, activity fields, multi-select tags, fixed outcomes, edit & delete). */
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

describe('AttemptSheet', () => {
  it('starts with Kind collapsed, prefills from previous attempt, and logs on 1-tap outcome', async () => {
    await start([
      session({
        id: 's1',
        startedAt: '2026-12-27T11:00:00Z',
        attempts: [
          attempt({
            id: 'a1',
            loggedAt: '2026-12-27T11:10:00Z',
            activity: 'boulder',
            grade: '6',
            outcome: 'send',
            tags: ['crimp'],
          }),
        ],
      }),
    ]);

    // Smart-launched on Session screen
    $('newAttemptBtn').click();
    expect($('attemptSheet').classList.contains('active')).toBe(true);
    expect($('kindBody').classList.contains('hidden')).toBe(true);
    expect($('kindSummaryText').textContent).toBe('boulder');
    expect($<HTMLInputElement>('field-grade').value).toBe('6');
    // Tags always start empty on a new attempt
    expect($('selectedTags')).toBeNull();
    // Previous outcome highlighted; boulder does not offer onsight
    expect(texts('#outcomeChips .chip')).toEqual(['flash', 'send', 'fail', 'working']);
    expect(q('#outcomeChips .chip.current').textContent).toBe('send');

    // Toggle a history tag + add a new one -> both move to #selectedTags above the input
    clickChip('tagChips', 'crimp');
    expect(texts('#tagChips .chip-small')).not.toContain('crimp');
    type('tagsInput', 'Body  Tension');
    q('#newTagChips .new-tag-chip').click();
    expect($<HTMLInputElement>('tagsInput').value).toBe('');
    expect(
      [...document.querySelectorAll('#selectedTags .selected-tag-chip')].map((e) =>
        e.getAttribute('data-tag'),
      ),
    ).toEqual(['crimp', 'body tension']);

    // 1-tap outcome saves immediately
    clickChip('outcomeChips', 'fail');
    expect($('attemptSheet').classList.contains('active')).toBe(false);
    const attempts = storedSessions()[0].attempts as Record<string, unknown>[];
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toMatchObject({
      activity: 'boulder',
      grade: '6',
      outcome: 'fail',
      tags: ['crimp', 'body tension'],
    });
  });

  it('switches Kind to route (showing onsight) and kilter (showing angle + grade)', async () => {
    await start([
      session({
        id: 's-old',
        startedAt: '2026-12-20T10:00:00Z',
        location: 'BW Ost',
        attempts: [
          attempt({ id: 'ak', activity: 'kilter', angle: '40', grade: 'v5', outcome: 'flash' }),
        ],
      }),
      session({
        id: 's-now',
        startedAt: '2026-12-27T11:00:00Z',
        location: 'BW Ost',
        attempts: [],
      }),
    ]);

    $('newAttemptBtn').click();
    $('kindHeader').click();
    expect($('kindBody').classList.contains('hidden')).toBe(false);

    // Switch to route -> offers onsight
    q('[data-activity="route"]').click();
    expect(texts('#outcomeChips .chip')).toEqual(['onsight', 'flash', 'send', 'fail', 'working']);
    // Empty grade blocks outcome chips
    type('field-grade', '');
    expect($('outcomeChips').classList.contains('blocked')).toBe(true);
    clickChip('outcomeChips', 'onsight');
    expect($('attemptSheet').classList.contains('active')).toBe(true); // did not save

    // Switch to kilter -> prefills previous kilter attempt at BW Ost and shows field labels for >1 field
    q('[data-activity="kilter"]').click();
    expect(texts('#activityFields label')).toEqual(['angle', 'grade']);
    expect($<HTMLInputElement>('field-angle').value).toBe('40');
    expect($<HTMLInputElement>('field-grade').value).toBe('v5');
    expect(q('#outcomeChips .chip.current').textContent).toBe('flash');

    clickChip('outcomeChips', 'send');
    expect(storedSessions()[1].attempts).toHaveLength(1);
    expect((storedSessions()[1].attempts as Record<string, unknown>[])[0]).toMatchObject({
      activity: 'kilter',
      angle: '40',
      grade: 'v5',
      outcome: 'send',
    });
  });

  it('edits an attempt by tapping its card and deletes with two-tap confirmation', async () => {
    await start([
      session({
        id: 's1',
        startedAt: '2026-12-27T11:00:00Z',
        attempts: [
          attempt({
            id: 'a1',
            activity: 'boulder',
            grade: '5',
            outcome: 'fail',
            tags: ['crimp'],
          }),
        ],
      }),
    ]);

    q('[data-attempt-id="a1"]').click();
    expect($('attemptSheetTitle').textContent).toBe('Edit');
    expect($('deleteBtn')).not.toBeNull();
    expect(document.querySelectorAll('#activityFields label')).toHaveLength(0);
    expect(
      [...document.querySelectorAll('#selectedTags .selected-tag-chip')].map((e) =>
        e.getAttribute('data-tag'),
      ),
    ).toEqual(['crimp']);

    // Deselect crimp from #selectedTags above the input and change grade + outcome
    q('#selectedTags [data-tag="crimp"]').click();
    expect($('selectedTags')).toBeNull();
    type('field-grade', '6');
    clickChip('outcomeChips', 'send');

    const [edited] = storedSessions()[0].attempts as Record<string, unknown>[];
    expect(edited.grade).toBe('6');
    expect(edited.outcome).toBe('send');
    expect('tags' in edited).toBe(false);

    // Reopen and delete with two taps
    q('[data-attempt-id="a1"]').click();
    $('deleteBtn').click();
    expect($('deleteBtn').textContent).toBe('Tap again to delete');
    expect(storedSessions()[0].attempts).toHaveLength(1);
    $('deleteBtn').click();
    expect(storedSessions()[0].attempts).toHaveLength(0);
    expect($('attemptSheet').classList.contains('active')).toBe(false);
  });

  it('keeps the sheet open on storage failure and alerts when edited attempt was deleted in another window', async () => {
    await start([
      session({
        id: 's1',
        startedAt: '2026-12-27T11:00:00Z',
        attempts: [attempt({ id: 'a1', grade: '5', outcome: 'flash' })],
      }),
    ]);

    // Storage failure keeps sheet open
    $('newAttemptBtn').click();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    clickChip('outcomeChips', 'send');
    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('Quota exceeded'));
    expect($('attemptSheet').classList.contains('active')).toBe(true);
    setItem.mockRestore();
    $('closeAttemptSheetBtn').click();

    // Another window deletes the attempt being edited
    q('[data-attempt-id="a1"]').click();
    localStorage.setItem(
      'clog',
      JSON.stringify({
        version: 'clog 0.2.0',
        sessions: [session({ id: 's1', startedAt: '2026-12-27T11:00:00Z', attempts: [] })],
      }),
    );
    clickChip('outcomeChips', 'send');
    expect(alertMock).toHaveBeenLastCalledWith(
      "Couldn't save the attempt: it was deleted in another window.",
    );
    expect($('attemptSheet').classList.contains('active')).toBe(false);
  });

  it('closes automatically if another window deletes the current session while the sheet is open', async () => {
    await start([
      session({
        id: 's1',
        startedAt: '2026-12-27T11:00:00Z',
        attempts: [],
      }),
    ]);

    $('newAttemptBtn').click();
    expect($('attemptSheet').classList.contains('active')).toBe(true);

    localStorage.setItem('clog', JSON.stringify({ version: 'clog 0.2.0', sessions: [] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'clog' }));

    expect($('homeScreen')).not.toBeNull();
    expect($('attemptSheet').classList.contains('active')).toBe(false);
  });
});
