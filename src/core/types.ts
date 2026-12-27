export type Category = 'success' | 'failure' | 'work';
export const CATEGORIES: readonly Category[] = ['success', 'failure', 'work'];

/** Numeric pre-session (`before`) and post-session (`after`) ratings. */
export type Rating = -1 | 0 | 1;
export const RATINGS: readonly Rating[] = [-1, 0, 1];

/** Attempt keys that are not activity fields. */
export const FIXED_KEYS = ['id', 'loggedAt', 'activity', 'outcome', 'tags'] as const;
/** Keys an activity field may not use: the fixed ones plus location and sync keys. */
export const RESERVED_KEYS: readonly string[] = [
  ...FIXED_KEYS,
  'location',
  'updatedAt',
  'deletedAt',
];

/** Valid keys on a Session object. */
export const SESSION_KEYS = ['id', 'startedAt', 'location', 'before', 'after', 'attempts'] as const;

/**
 * One logged attempt, nested inside a session. Fixed keys plus optional `tags` and the
 * activity's own text fields (e.g. `grade`, `angle`).
 */
export interface Attempt {
  id: string;
  /** When the attempt was logged (ISO timestamp), not when the climb happened. */
  loggedAt: string;
  activity: string;
  outcome: string;
  /** Optional normalised tags (e.g. what felt hard); omitted when empty. */
  tags?: string[];
  [field: string]: string | string[] | undefined;
}

/** One gym or crag visit containing its nested attempts (oldest first). */
export interface Session {
  id: string;
  /** When the session started (ISO timestamp). */
  startedAt: string;
  /** Gym or outdoor sector, free text (cleaned, case kept). */
  location: string;
  /** Pre-session rating: -1 (weak), 0 (ok), 1 (strong). */
  before?: Rating;
  /** Post-session rating: -1 (easy), 0 (normal), 1 (hard). */
  after?: Rating;
  /** Oldest first. */
  attempts: Attempt[];
}

/** Fixed outcome definition in `src/config.ts`. */
export interface Outcome {
  /** The outcome's id: a normalised name (see core/text.ts). */
  name: string;
  category: Category;
}
