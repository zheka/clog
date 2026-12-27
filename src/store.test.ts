import { describe, expect, it, vi } from 'vitest';
import type { AttemptInput } from './core/attempt';
import { makeAttempt, makeSession } from './core/test-helpers';
import type { Session } from './core/types';
import { serialize, type SavedText } from './data/storage';
import { createStore } from './store';

const attemptInput: AttemptInput = {
  activity: 'boulder',
  outcome: 'send',
  fields: { grade: 'v5' },
  tags: ['crimp'],
};

/** One place to save to, shared by every store (window) created on it. */
function memoryStorage(raw: string | null = null) {
  const storage = {
    raw,
    read: vi.fn(() => storage.raw),
    write: vi.fn((next: string) => void (storage.raw = next)),
    remove: vi.fn(() => void (storage.raw = null)),
  };
  return storage satisfies SavedText;
}

const saved = (sessions: Session[]) => serialize(sessions);
const NEWER = JSON.stringify({ version: 'clog 9.0.0', sessions: [] });

function setup(sessions: Session[] = []) {
  const storage = memoryStorage(saved(sessions));
  const store = createStore(storage);
  const listener = vi.fn();
  store.subscribe(listener);
  return { store, storage, listener };
}

describe('store', () => {
  it('loads what is saved, or starts empty', () => {
    const s = makeSession({ attempts: [makeAttempt()] });
    expect(createStore(memoryStorage(saved([s]))).state.value.sessions).toEqual([s]);
    const empty = createStore(memoryStorage());
    expect(empty.state.value).toEqual({ sessions: [] });
    expect(empty.status.value).toEqual({ kind: 'ready' });
  });

  it('throws when the storage cannot be read at all (the app must not start)', () => {
    const storage = memoryStorage();
    storage.read.mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => createStore(storage)).toThrow('blocked');
  });

  it('adds, updates, and deletes a session', () => {
    const { store, listener } = setup();
    const res = store.addSession({ location: 'BW Ost', before: 0 });
    expect(res).toEqual({ ok: true, id: expect.any(String) });
    if (!res.ok) return;
    expect(store.state.value.sessions).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(store.updateSession(res.id, { location: 'Home Wall', after: 1, before: null })).toEqual({
      ok: true,
    });
    const updated = store.state.value.sessions[0];
    expect(updated.location).toBe('Home Wall');
    expect(updated.after).toBe(1);
    expect('before' in updated).toBe(false);

    expect(store.deleteSession(res.id)).toEqual({ ok: true });
    expect(store.state.value.sessions).toEqual([]);
  });

  it('adds, updates, and deletes attempts inside a session', () => {
    const s = makeSession();
    const { store } = setup([s]);
    expect(store.addAttempt(s.id, attemptInput)).toEqual({ ok: true });
    const [added] = store.state.value.sessions[0].attempts;
    expect(added).toEqual({
      id: expect.any(String),
      loggedAt: expect.any(String),
      activity: 'boulder',
      grade: 'v5',
      outcome: 'send',
      tags: ['crimp'],
    });

    expect(
      store.updateAttempt(s.id, added.id, {
        activity: 'kilter',
        fields: { angle: '40', grade: 'v6' },
        outcome: 'flash',
      }),
    ).toEqual({ ok: true });
    const [edited] = store.state.value.sessions[0].attempts;
    expect(edited).toEqual({
      id: added.id,
      loggedAt: added.loggedAt,
      activity: 'kilter',
      angle: '40',
      grade: 'v6',
      outcome: 'flash',
    });

    expect(store.deleteAttempt(s.id, added.id)).toEqual({ ok: true });
    expect(store.state.value.sessions[0].attempts).toEqual([]);
  });

  it('replaces everything', () => {
    const { store } = setup([makeSession()]);
    const imported = { sessions: [makeSession({ location: 'Crag' })] };
    expect(store.replaceAll(imported)).toEqual({ ok: true });
    expect(store.state.value).toEqual(imported);
  });

  it('changes nothing when saving fails, and says why', () => {
    const { store, storage, listener } = setup([makeSession()]);
    const before = store.state.value;
    storage.write.mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    expect(store.addSession({ location: 'Gym' })).toEqual({
      ok: false,
      reason: 'storage',
      message: 'The quota has been exceeded.',
    });
    expect(store.state.value).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  describe('saved data that cannot be used', () => {
    it('starts with the problem status and empty data', () => {
      const store = createStore(memoryStorage('{oops'));
      expect(store.status.value).toEqual({
        kind: 'problem',
        problems: [expect.stringMatching(/^not valid JSON/)],
        raw: '{oops',
        newer: false,
      });
      expect(store.state.value).toEqual({ sessions: [] });
    });

    it('tells data saved by a newer version apart', () => {
      const status = createStore(memoryStorage(NEWER)).status.value;
      expect(status.kind === 'problem' && status.newer).toBe(true);
    });

    it('refuses every change while the status is problem, saving nothing', () => {
      const storage = memoryStorage('{oops');
      const store = createStore(storage);
      expect(store.addSession({ location: 'Gym' })).toMatchObject({
        ok: false,
        reason: 'unreadable',
      });
      expect(storage.write).not.toHaveBeenCalled();
      expect(storage.raw).toBe('{oops');
    });

    it('starts fresh: deletes the saved data, empty and ready', () => {
      const storage = memoryStorage('{oops');
      const store = createStore(storage);
      expect(store.startFresh()).toEqual({ ok: true });
      expect(storage.raw).toBeNull();
      expect(store.status.value).toEqual({ kind: 'ready' });
      expect(store.addSession({ location: 'Gym' })).toMatchObject({ ok: true });
    });
  });

  describe('two windows saving to the same place', () => {
    function twoWindows(sessions: Session[] = []) {
      const storage = memoryStorage(saved(sessions));
      return { storage, mine: createStore(storage), theirs: createStore(storage) };
    }

    it('makes a change on what the other window saved, not on stale data', () => {
      const s = makeSession();
      const { mine, theirs } = twoWindows([s]);
      theirs.addAttempt(s.id, attemptInput);
      mine.addAttempt(s.id, attemptInput);
      expect(mine.state.value.sessions[0].attempts).toHaveLength(2);
    });

    it('shows what the other window saved on refresh, without saving it again', () => {
      const s = makeSession();
      const { storage, mine, theirs } = twoWindows([s]);
      theirs.addAttempt(s.id, attemptInput);
      storage.write.mockClear();
      const listener = vi.fn();
      mine.subscribe(listener);
      expect(mine.refresh()).toEqual({ ok: true });
      expect(mine.state.value).toEqual(theirs.state.value);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(storage.write).not.toHaveBeenCalled();
    });

    it('editing an attempt the other window deleted is refused, not lost silently', () => {
      const a = makeAttempt();
      const s = makeSession({ attempts: [a] });
      const { storage, mine, theirs } = twoWindows([s]);
      theirs.deleteAttempt(s.id, a.id);
      const raw = storage.raw;
      expect(mine.updateAttempt(s.id, a.id, attemptInput)).toEqual({
        ok: false,
        reason: 'gone',
        message: 'it was deleted in another window',
      });
      expect(storage.raw).toBe(raw);
      expect(mine.state.value.sessions[0].attempts).toEqual([]);
    });

    it('deleting what the other window already deleted counts as done', () => {
      const s = makeSession();
      const { storage, mine, theirs } = twoWindows([s]);
      theirs.deleteSession(s.id);
      storage.write.mockClear();
      expect(mine.deleteSession(s.id)).toEqual({ ok: true });
      expect(storage.write).not.toHaveBeenCalled();
    });

    it('saves nothing over data it cannot read, and shows the problem instead', () => {
      const { storage, mine } = twoWindows([makeSession()]);
      storage.raw = NEWER;
      expect(mine.addSession({ location: 'Gym' })).toMatchObject({
        ok: false,
        reason: 'unreadable',
      });
      expect(mine.replaceAll({ sessions: [] })).toMatchObject({ ok: false });
      expect(storage.raw).toBe(NEWER);
      expect(mine.status.value).toMatchObject({ kind: 'problem', newer: true, raw: NEWER });
    });
  });
});
