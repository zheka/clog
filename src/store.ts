import { signal, type ReadonlySignal } from '@preact/signals';
import { createAttempt, withChanges, type AttemptInput } from './core/attempt';
import type { Attempt, Outcome } from './core/types';

export interface State {
  /** Oldest first. */
  readonly attempts: Attempt[];
  readonly outcomes: Outcome[];
}

export type Listener = (state: State, prev: State) => void;

/**
 * App state plus the only functions that change it. Every change replaces the state
 * (arrays are never mutated, so `state.attempts !== prev.attempts` means attempts changed),
 * saves it, then publishes it: views read `state` (a signal), others can `subscribe`.
 *
 * The app can be open in more than one window, all saving to the same place. So every change
 * first takes in what other windows saved (`changes`) and is made on that, never on stale data.
 */
export interface Store {
  /** The current state; components that read it update when it changes. */
  readonly state: ReadonlySignal<State>;
  /** Calls `listener` after every change. Returns a function that unsubscribes. */
  subscribe(listener: Listener): () => void;
  addAttempt(input: AttemptInput): Attempt;
  updateAttempt(id: string, input: AttemptInput): void;
  deleteAttempt(id: string): void;
  /** Registers an outcome unless one with the same (normalised) name exists. */
  addOutcome(outcome: Outcome): void;
  /** Replaces everything (an imported backup). */
  replaceAll(state: State): void;
  /** Takes in what other windows saved, if anything. */
  refresh(): void;
}

export function createStore(
  initial: State,
  save: (state: State) => void,
  /** What other windows saved since this one last loaded or saved, or null if nothing. */
  changes: () => State | null = () => null,
): Store {
  const current = signal(initial);
  const listeners = new Set<Listener>();

  function publish(next: State) {
    const prev = current.peek();
    current.value = next;
    listeners.forEach((listener) => listener(next, prev));
  }

  /** The up-to-date state: what this window has, or what another window saved since. */
  function latest(): State {
    const changed = changes();
    if (changed) publish(changed);
    return current.peek();
  }

  function setState(next: State) {
    // Save first: if saving fails, nothing changes on screen.
    save(next);
    publish(next);
  }

  return {
    state: current,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    addAttempt(input) {
      const attempt = createAttempt(input);
      const state = latest();
      setState({ ...state, attempts: [...state.attempts, attempt] });
      return attempt;
    },

    updateAttempt(id, input) {
      const state = latest();
      setState({
        ...state,
        attempts: state.attempts.map((a) => (a.id === id ? withChanges(a, input) : a)),
      });
    },

    deleteAttempt(id) {
      const state = latest();
      setState({ ...state, attempts: state.attempts.filter((a) => a.id !== id) });
    },

    addOutcome(outcome) {
      const state = latest();
      if (state.outcomes.some((o) => o.name === outcome.name)) return;
      setState({ ...state, outcomes: [...state.outcomes, outcome] });
    },

    replaceAll(state) {
      latest(); // throws, saving nothing, when another window saved data this one can't read
      setState(state);
    },

    refresh() {
      latest();
    },
  };
}
