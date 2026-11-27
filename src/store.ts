import { signal, type ReadonlySignal } from '@preact/signals';
import { createAttempt, withChanges, type AttemptInput } from './core/attempt';
import type { Attempt, Outcome } from './core/types';
import { parseSaved, serialize, type SavedText } from './data/storage';

export interface State {
  /** Oldest first. */
  readonly attempts: Attempt[];
  readonly outcomes: Outcome[];
}

/** Whether the saved data can be used. While it can't, the app shows only the problem screen. */
export type Status =
  | { kind: 'ready' }
  /**
   * `raw` is the saved text, unchanged. `newer`: a newer version of the app saved it (the data
   * is fine; updating this app is the fix).
   */
  | { kind: 'problem'; problems: string[]; raw: string; newer: boolean };

/**
 * What became of a change. `gone`: the attempt was deleted (in another window). `storage`: the
 * browser's storage failed (full, or blocked). `unreadable`: the saved data can't be used (the
 * status is now `problem`, and the problem screen says why).
 */
export type Result =
  { ok: true } | { ok: false; reason: 'gone' | 'storage' | 'unreadable'; message: string };

export type Listener = (state: State, prev: State) => void;

/**
 * The saved data: app state, and the only functions that change it.
 *
 * Every change replaces the state (arrays are never mutated, so `state.attempts !==
 * prev.attempts` means attempts changed), saves it, then publishes it: views read `state` (a
 * signal), others can `subscribe`. Changes never throw: they return a `Result`, and when nothing
 * could be saved, nothing changes.
 *
 * The app can be open in more than one window (the installed app and a browser tab), all
 * saving to the same place. So every change first takes in what other windows saved and is made
 * on that, never on stale data; `refresh` does just that.
 */
export interface Store {
  readonly state: ReadonlySignal<State>;
  readonly status: ReadonlySignal<Status>;
  /** Calls `listener` after every change of the state. Returns a function that unsubscribes. */
  subscribe(listener: Listener): () => void;
  addAttempt(input: AttemptInput): Result;
  /** `gone` if the attempt no longer exists. */
  updateAttempt(id: string, input: AttemptInput): Result;
  /** An attempt that no longer exists counts as deleted. */
  deleteAttempt(id: string): Result;
  /** Registers an outcome unless one with the same (normalised) name exists. */
  addOutcome(outcome: Outcome): Result;
  /** Replaces everything (an imported backup). */
  replaceAll(state: State): Result;
  /** Takes in what other windows saved, if anything. */
  refresh(): Result;
  /** Deletes the saved data and starts empty (the way out of the problem screen). */
  startFresh(): Result;
}

const OK: Result = { ok: true };

function problem({ problems, raw, newer }: { problems: string[]; raw: string; newer: boolean }) {
  return { kind: 'problem', problems, raw, newer } as const;
}
const EMPTY: State = { attempts: [], outcomes: [] };

/** A storage call that threw, as a Result. */
export function storageFailure(err: unknown): Result {
  // A DOMException (e.g. QuotaExceededError) has a message but isn't always an Error.
  const message = (err as { message?: unknown } | null)?.message ?? String(err);
  return { ok: false, reason: 'storage', message: String(message) };
}

/** Throws when the storage can't be read at all: then the app must not start. */
export function createStore(storage: SavedText): Store {
  /**
   * The saved text as this window last read or wrote it. When the saved text differs, another
   * window saved since, and this window's data is out of date.
   */
  let lastSeen = storage.read();
  const loaded = parseSaved(lastSeen);
  const current = signal<State>(
    loaded.ok ? { attempts: loaded.attempts, outcomes: loaded.outcomes } : EMPTY,
  );
  const status = signal<Status>(loaded.ok ? { kind: 'ready' } : problem(loaded));
  const listeners = new Set<Listener>();

  function publish(next: State) {
    const prev = current.peek();
    current.value = next;
    listeners.forEach((listener) => listener(next, prev));
  }

  /** Brings the state up to what is saved now. */
  function takeIn(): Result {
    const now = status.peek();
    if (now.kind === 'problem')
      return { ok: false, reason: 'unreadable', message: now.problems[0] };
    let raw: string | null;
    try {
      raw = storage.read();
    } catch (err) {
      return storageFailure(err);
    }
    if (raw === lastSeen) return OK;
    const parsed = parseSaved(raw);
    if (!parsed.ok) {
      // Never saved over: e.g. a newer version of the app saved it. Show the problem screen.
      status.value = problem(parsed);
      return { ok: false, reason: 'unreadable', message: parsed.problems[0] };
    }
    lastSeen = raw;
    publish({ attempts: parsed.attempts, outcomes: parsed.outcomes });
    return OK;
  }

  /**
   * Makes a change on the latest saved data and saves it. `make` returns the next state, the
   * same state for no change, or `gone`.
   */
  function change(make: (state: State) => State | 'gone'): Result {
    const fresh = takeIn();
    if (!fresh.ok) return fresh;
    const state = current.peek();
    const next = make(state);
    if (next === 'gone') {
      return { ok: false, reason: 'gone', message: 'it was deleted in another window' };
    }
    if (next === state) return OK;
    const raw = serialize(next.attempts, next.outcomes);
    try {
      storage.write(raw);
    } catch (err) {
      return storageFailure(err); // nothing changes on screen
    }
    lastSeen = raw;
    publish(next);
    return OK;
  }

  return {
    state: current,
    status,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    addAttempt(input) {
      const attempt = createAttempt(input);
      return change((s) => ({ ...s, attempts: [...s.attempts, attempt] }));
    },

    updateAttempt(id, input) {
      return change((s) => {
        if (!s.attempts.some((a) => a.id === id)) return 'gone';
        return { ...s, attempts: s.attempts.map((a) => (a.id === id ? withChanges(a, input) : a)) };
      });
    },

    deleteAttempt(id) {
      return change((s) =>
        s.attempts.some((a) => a.id === id)
          ? { ...s, attempts: s.attempts.filter((a) => a.id !== id) }
          : s,
      );
    },

    addOutcome(outcome) {
      return change((s) =>
        s.outcomes.some((o) => o.name === outcome.name)
          ? s
          : { ...s, outcomes: [...s.outcomes, outcome] },
      );
    },

    replaceAll(next) {
      return change(() => next);
    },

    refresh: takeIn,

    startFresh() {
      try {
        storage.remove();
      } catch (err) {
        return storageFailure(err);
      }
      lastSeen = null;
      status.value = { kind: 'ready' };
      publish(EMPTY);
      return OK;
    },
  };
}
