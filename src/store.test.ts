import { describe, expect, it, vi } from 'vitest';
import type { AttemptInput } from './core/attempt';
import { makeAttempt } from './core/test-helpers';
import { createStore, type State } from './store';

const input: AttemptInput = {
  activity: 'boulder',
  location: 'BW Ost',
  outcome: 'flash',
  fields: { grade: 'v5' },
};

function setup(initial: Partial<State> = {}) {
  const save = vi.fn();
  const store = createStore({ attempts: [], outcomes: [], ...initial }, save);
  const listener = vi.fn();
  store.subscribe(listener);
  return { store, save, listener };
}

describe('store', () => {
  it('adds an attempt with a new id and the current time, saves and notifies', () => {
    const { store, save, listener } = setup();
    const added = store.addAttempt(input);
    expect(added).toEqual({
      id: expect.any(String),
      loggedAt: expect.any(String),
      activity: 'boulder',
      location: 'BW Ost',
      grade: 'v5',
      outcome: 'flash',
    });
    expect(store.state.value.attempts).toEqual([added]);
    expect(save).toHaveBeenCalledWith(store.state.value);
    expect(listener).toHaveBeenCalledWith(store.state.value, { attempts: [], outcomes: [] });
  });

  it('stores the activity fields it is given', () => {
    const { store } = setup();
    const added = store.addAttempt({
      ...input,
      activity: 'kilter',
      fields: { angle: '40', grade: 'v5' },
    });
    expect(added.angle).toBe('40');
  });

  it('updates an attempt without changing its id or time, or other attempts', () => {
    const a = makeAttempt({ activity: 'kilter', angle: '40' });
    const b = makeAttempt();
    const { store } = setup({ attempts: [a, b] });
    store.updateAttempt(a.id, { ...input, activity: 'route' });
    const [updated, other] = store.state.value.attempts;
    expect(updated).toEqual({
      id: a.id,
      loggedAt: a.loggedAt,
      activity: 'route',
      location: 'BW Ost',
      grade: 'v5',
      outcome: 'flash',
    });
    expect(other).toBe(b);
    expect(a.activity).toBe('kilter'); // the original object is not mutated
  });

  it('deletes an attempt', () => {
    const [a, b] = [makeAttempt(), makeAttempt()];
    const { store } = setup({ attempts: [a, b] });
    store.deleteAttempt(a.id);
    expect(store.state.value.attempts).toEqual([b]);
  });

  it('adds an outcome once, without touching attempts', () => {
    const { store, listener } = setup({ outcomes: [{ name: 'flash', category: 'success' }] });
    const attemptsBefore = store.state.value.attempts;
    store.addOutcome({ name: 'flash', category: 'failure' });
    expect(listener).not.toHaveBeenCalled();
    store.addOutcome({ name: 'fell', category: 'failure' });
    expect(store.state.value.outcomes.map((o) => o.name)).toEqual(['flash', 'fell']);
    expect(store.state.value.attempts).toBe(attemptsBefore);
  });

  it('replaces everything', () => {
    const outcomes = [{ name: 'flash', category: 'success' as const }];
    const { store } = setup({ attempts: [makeAttempt()], outcomes });
    const imported = { attempts: [makeAttempt()], outcomes: [] };
    store.replaceAll(imported);
    expect(store.state.value).toEqual(imported);
  });

  describe('with another window saving too', () => {
    it('makes a change on what the other window saved, not on stale data', () => {
      const theirs = makeAttempt();
      let changed: State | null = { attempts: [theirs], outcomes: [] };
      const save = vi.fn();
      const store = createStore({ attempts: [], outcomes: [] }, save, () => {
        const c = changed;
        changed = null;
        return c;
      });
      const added = store.addAttempt(input);
      expect(store.state.value.attempts).toEqual([theirs, added]);
      expect(save).toHaveBeenLastCalledWith({ attempts: [theirs, added], outcomes: [] });
    });

    it('shows what the other window saved on refresh, without saving it again', () => {
      const theirs = { attempts: [makeAttempt()], outcomes: [] };
      const save = vi.fn();
      const store = createStore({ attempts: [], outcomes: [] }, save, () => theirs);
      const listener = vi.fn();
      store.subscribe(listener);
      store.refresh();
      expect(store.state.value).toBe(theirs);
      expect(listener).toHaveBeenCalledWith(theirs, { attempts: [], outcomes: [] });
      expect(save).not.toHaveBeenCalled();
    });

    it("saves nothing when it can't read what the other window saved", () => {
      const save = vi.fn();
      const store = createStore({ attempts: [], outcomes: [] }, save, () => {
        throw new Error('newer version');
      });
      expect(() => store.addAttempt(input)).toThrow('newer version');
      expect(save).not.toHaveBeenCalled();
      expect(store.state.value.attempts).toEqual([]);
    });

    it("replaces nothing when it can't read what the other window saved", () => {
      const save = vi.fn();
      const store = createStore({ attempts: [], outcomes: [] }, save, () => {
        throw new Error('newer version');
      });
      expect(() => store.replaceAll({ attempts: [makeAttempt()], outcomes: [] })).toThrow(
        'newer version',
      );
      expect(save).not.toHaveBeenCalled();
      expect(store.state.value.attempts).toEqual([]);
    });
  });

  it('stops notifying after unsubscribe', () => {
    const { store } = setup();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.addAttempt(input);
    expect(listener).not.toHaveBeenCalled();
  });
});
