import { config, findActivity, type AppConfig } from '../config';
import { normalizeName } from './text';
import { FIXED_KEYS, type Attempt } from './types';

export function generateId(): string {
  return crypto.randomUUID();
}

/** Reads an activity field value from an attempt (empty string when missing or non-string). */
export function getField(attempt: Attempt, field: string): string {
  const value = attempt[field];
  return typeof value === 'string' ? value : '';
}

/** Normalises, filters empties, and deduplicates "what was hard" tags preserving order. */
export function normalizeHardTags(tags: readonly string[] | undefined): string[] {
  if (!tags) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const norm = normalizeName(raw);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

/** What the attempt form provides when logging or editing an attempt (values already cleaned). */
export interface AttemptInput {
  activity: string;
  outcome: string;
  /** The activity's own fields; empty values are left out. */
  fields: Record<string, string>;
  /** Optional "what was hard" tags; omitted on the stored attempt when empty. */
  hard?: string[];
}

export function createAttempt(input: AttemptInput, now = new Date()): Attempt {
  return withChanges({ id: generateId(), loggedAt: now.toISOString() } as Attempt, input);
}

/**
 * The attempt with the form's values applied; id and time unchanged.
 * The form's activity fields replace those of the attempt's previous activity, so switching
 * from kilter to boulder drops the angle. Fields the previous activity didn't list (still
 * defined in the config, e.g. after a field was taken off an activity) are kept as they are.
 */
export function withChanges(
  attempt: Attempt,
  input: AttemptInput,
  cfg: AppConfig = config,
): Attempt {
  const previousFields = new Set(findActivity(attempt.activity, cfg)?.fields ?? []);
  // Key order as in the design: id, loggedAt, activity, activity fields, outcome, optional hard.
  const updated: Record<string, string | string[]> = {
    id: attempt.id,
    loggedAt: attempt.loggedAt,
    activity: input.activity,
  };
  for (const [field, value] of Object.entries(attempt)) {
    const fixed = (FIXED_KEYS as readonly string[]).includes(field);
    if (
      !fixed &&
      typeof value === 'string' &&
      !previousFields.has(field) &&
      !(field in input.fields)
    ) {
      updated[field] = value;
    }
  }
  for (const [field, value] of Object.entries(input.fields)) {
    if (value !== '') updated[field] = value;
  }
  updated.outcome = input.outcome;
  const hard = normalizeHardTags(input.hard);
  if (hard.length > 0) updated.hard = hard;
  return updated as Attempt;
}

/** Oldest first. */
export function sortByTime(attempts: Attempt[]): Attempt[] {
  return [...attempts].sort(
    (a, b) => new Date(a.loggedAt).getTime() - new Date(b.loggedAt).getTime(),
  );
}
