import { describe, expect, it, vi } from 'vitest';
import type { AttemptInput } from './core/attempt';
import { makeAttempt } from './core/test-helpers';
import type { Attempt, Outcome } from './core/types';
import { serialize, type SavedText } from './data/storage';
import { createStore, type State } from './store';

const input: AttemptInput = {
  activity: 'boulder',
  location: 'BW Ost',
  outcome: 'flash',
  fields: { grade: 'v5' },
};
const FLASH: Outcome = { name: 'flash', category: 'success' };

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

const saved = (attempts: Attempt[], outcomes: Outcome[] = [FLASH]) => serialize(attempts, outcomes);
const NEWER = JSON.stringify({ version: 'clog 9.0.0', outcomes: [], attempts: [] });

function setup(attempts: Attempt[] = [], outcomes: Outcome[] = [FLASH]) {
  const storage = memoryStorage(saved(attempts, outcomes));
  const store = createStore(storage);
  const listener = vi.fn();
  store.subscribe(listener);
  return { store, storage, listener };
}

const ids = (state: State) => state.attempts.map((a) => a.id);

describe('store', () => {
  it('loads what is saved, or starts empty', () => {
    const a = makeAttempt();
    expect(createStore(memoryStorage(saved([a]))).state.value.attempts).toEqual([a]);
    const empty = createStore(memoryStorage());
    expect(empty.state.value).toEqual({ attempts: [], outcomes: [] });
    expect(empty.status.value).toEqual({ kind: 'ready' });
  });

  it('throws when the storage cannot be read at all (the app must not start)', () => {
    const storage = memoryStorage();
    storage.read.mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => createStore(storage)).toThrow('blocked');
  });

  it('adds an attempt with a new id and the current time, saves and notifies', () => {
    const { store, storage, listener } = setup();
    expect(store.addAttempt(input)).toEqual({ ok: true });
    const [added] = store.state.value.attempts;
    expect(added).toEqual({
      id: expect.any(String),
      loggedAt: expect.any(String),
      activity: 'boulder',
      location: 'BW Ost',
      grade: 'v5',
      outcome: 'flash',
    });
    expect(storage.raw).toBe(saved([added]));
    expect(listener).toHaveBeenCalledWith(store.state.value, {
      attempts: [],
      outcomes: [FLASH],
    });
  });

  it('stores the activity fields it is given', () => {
    const { store } = setup();
    store.addAttempt({ ...input, activity: 'kilter', fields: { angle: '40', grade: 'v5' } });
    expect(store.state.value.attempts[0].angle).toBe('40');
  });

  it('updates an attempt without changing its id or time, or other attempts', () => {
    const a = makeAttempt({ activity: 'kilter', angle: '40' });
    const b = makeAttempt();
    const { store } = setup([a, b]);
    expect(store.updateAttempt(a.id, { ...input, activity: 'route' })).toEqual({ ok: true });
    const [updated, other] = store.state.value.attempts;
    expect(updated).toEqual({
      id: a.id,
      loggedAt: a.loggedAt,
      activity: 'route',
      location: 'BW Ost',
      grade: 'v5',
      outcome: 'flash',
    });
    expect(other).toEqual(b);
    expect(a.activity).toBe('kilter'); // the original object is not mutated
  });

  it('deletes an attempt', () => {
    const [a, b] = [makeAttempt(), makeAttempt()];
    const { store } = setup([a, b]);
    expect(store.deleteAttempt(a.id)).toEqual({ ok: true });
    expect(store.state.value.attempts).toEqual([b]);
  });

  it('adds an outcome once, without touching attempts', () => {
    const { store, storage, listener } = setup();
    const attemptsBefore = store.state.value.attempts;
    expect(store.addOutcome({ name: 'flash', category: 'failure' })).toEqual({ ok: true });
    expect(listener).not.toHaveBeenCalled();
    expect(storage.write).not.toHaveBeenCalled();
    store.addOutcome({ name: 'fell', category: 'failure' });
    expect(store.state.value.outcomes.map((o) => o.name)).toEqual(['flash', 'fell']);
    expect(store.state.value.attempts).toBe(attemptsBefore);
  });

  it('replaces everything', () => {
    const { store } = setup([makeAttempt()]);
    const imported = { attempts: [makeAttempt()], outcomes: [] };
    expect(store.replaceAll(imported)).toEqual({ ok: true });
    expect(store.state.value).toEqual(imported);
  });

  it('changes nothing when saving fails, and says why', () => {
    const { store, storage, listener } = setup([makeAttempt()]);
    const before = store.state.value;
    storage.write.mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    expect(store.addAttempt(input)).toEqual({
      ok: false,
      reason: 'storage',
      message: 'The quota has been exceeded.',
    });
    expect(store.state.value).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe', () => {
    const { store } = setup();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.addAttempt(input);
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
      expect(store.state.value).toEqual({ attempts: [], outcomes: [] });
    });

    it('tells data saved by a newer version apart', () => {
      const status = createStore(memoryStorage(NEWER)).status.value;
      expect(status.kind === 'problem' && status.newer).toBe(true);
    });

    it('refuses every change while the status is problem, saving nothing', () => {
      const storage = memoryStorage('{oops');
      const store = createStore(storage);
      expect(store.addAttempt(input)).toMatchObject({ ok: false, reason: 'unreadable' });
      expect(storage.write).not.toHaveBeenCalled();
      expect(storage.raw).toBe('{oops');
    });

    it('starts fresh: deletes the saved data, empty and ready', () => {
      const storage = memoryStorage('{oops');
      const store = createStore(storage);
      expect(store.startFresh()).toEqual({ ok: true });
      expect(storage.raw).toBeNull();
      expect(store.status.value).toEqual({ kind: 'ready' });
      expect(store.addAttempt(input)).toEqual({ ok: true });
      expect(storage.raw).not.toBeNull();
    });

    it('stays on the problem when the saved data cannot be deleted', () => {
      const storage = memoryStorage('{oops');
      storage.remove.mockImplementation(() => {
        throw new Error('blocked');
      });
      const store = createStore(storage);
      expect(store.startFresh()).toEqual({ ok: false, reason: 'storage', message: 'blocked' });
      expect(store.status.value.kind).toBe('problem');
    });
  });

  describe('two windows saving to the same place', () => {
    function twoWindows(attempts: Attempt[] = []) {
      const storage = memoryStorage(saved(attempts));
      return { storage, mine: createStore(storage), theirs: createStore(storage) };
    }

    it('makes a change on what the other window saved, not on stale data', () => {
      const { mine, theirs } = twoWindows();
      theirs.addAttempt(input);
      const [their] = theirs.state.value.attempts;
      mine.addAttempt(input);
      expect(ids(mine.state.value)).toEqual([their.id, expect.any(String)]);
      expect(mine.state.value.attempts).toHaveLength(2);
    });

    it('shows what the other window saved on refresh, without saving it again', () => {
      const { storage, mine, theirs } = twoWindows();
      theirs.addAttempt(input);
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
      const { storage, mine, theirs } = twoWindows([a]);
      theirs.deleteAttempt(a.id);
      const raw = storage.raw;
      expect(mine.updateAttempt(a.id, input)).toEqual({
        ok: false,
        reason: 'gone',
        message: 'it was deleted in another window',
      });
      expect(storage.raw).toBe(raw);
      expect(mine.state.value.attempts).toEqual([]);
    });

    it('deleting what the other window already deleted counts as done', () => {
      const a = makeAttempt();
      const { storage, mine, theirs } = twoWindows([a]);
      theirs.deleteAttempt(a.id);
      storage.write.mockClear();
      expect(mine.deleteAttempt(a.id)).toEqual({ ok: true });
      expect(storage.write).not.toHaveBeenCalled();
    });

    it('saves nothing over data it cannot read, and shows the problem instead', () => {
      const { storage, mine } = twoWindows([makeAttempt()]);
      storage.raw = NEWER; // a newer version of the app, in another window
      expect(mine.addAttempt(input)).toMatchObject({ ok: false, reason: 'unreadable' });
      expect(mine.replaceAll({ attempts: [], outcomes: [] })).toMatchObject({ ok: false });
      expect(storage.raw).toBe(NEWER);
      expect(mine.status.value).toMatchObject({ kind: 'problem', newer: true, raw: NEWER });
    });

    it('a refresh finds data it cannot read too', () => {
      const { storage, mine } = twoWindows();
      storage.raw = NEWER;
      expect(mine.refresh()).toMatchObject({ ok: false, reason: 'unreadable' });
      expect(mine.status.value.kind).toBe('problem');
    });
  });
});
