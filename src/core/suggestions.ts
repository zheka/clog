import { getField } from './attempt';
import type { Attempt, Session } from './types';

/** Where the attempt form currently is: the selected activity and the session's location. */
export interface Scope {
  activity: string;
  location: string;
}

type AttemptEntry = { session: Session; attempt: Attempt };
type Pool = (entry: AttemptEntry) => boolean;

/** Flattens sessions (stored oldest first) into newest-first attempt entries. */
function newestAttempts(sessions: readonly Session[]): AttemptEntry[] {
  const entries: AttemptEntry[] = [];
  for (let si = sessions.length - 1; si >= 0; si--) {
    const session = sessions[si];
    for (let ai = session.attempts.length - 1; ai >= 0; ai--) {
      entries.push({ session, attempt: session.attempts[ai] });
    }
  }
  return entries;
}

/**
 * Orders values for typed text, ignoring case: values starting with it, then values containing
 * it, then (with `backfill`) the rest. Otherwise keeps the given order. No text keeps the order.
 */
export function rankByQuery(values: string[], query: string, backfill = true): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return values;
  const starts: string[] = [];
  const contains: string[] = [];
  const rest: string[] = [];
  for (const v of values) {
    const lower = v.toLowerCase();
    if (lower.startsWith(q)) starts.push(v);
    else if (lower.includes(q)) contains.push(v);
    else rest.push(v);
  }
  return backfill ? [...starts, ...contains, ...rest] : [...starts, ...contains];
}

/** Distinct session locations, most recent session first (case kept). */
export function locationCandidates(sessions: readonly Session[]): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  for (let i = sessions.length - 1; i >= 0; i--) {
    const loc = sessions[i].location;
    if (!loc || seen.has(loc)) continue;
    seen.add(loc);
    values.push(loc);
  }
  return values;
}

export function suggestLocations(
  sessions: readonly Session[],
  query: string,
  limit: number,
): string[] {
  return rankByQuery(locationCandidates(sessions), query, true).slice(0, limit);
}

/**
 * Candidate values for an activity field (e.g. `grade`, `angle`), pool by pool, most recent
 * first: same activity + location, then same activity, then all activities.
 */
export function fieldCandidates(
  sessions: readonly Session[],
  field: string,
  scope: Scope,
  excludeAttemptId: string | null = null,
): string[] {
  const entries = newestAttempts(sessions);
  const sameActivity: Pool = ({ attempt }) => attempt.activity === scope.activity;
  const pools: Pool[] = [
    (e) => sameActivity(e) && e.session.location === scope.location,
    sameActivity,
    () => true,
  ];
  const values: string[] = [];
  const seen = new Set<string>();
  for (const inPool of pools) {
    for (const entry of entries) {
      if (excludeAttemptId && entry.attempt.id === excludeAttemptId) continue;
      const value = getField(entry.attempt, field);
      if (!value || seen.has(value) || !inPool(entry)) continue;
      seen.add(value);
      values.push(value);
    }
  }
  return values;
}

export function suggestFieldValues(
  sessions: readonly Session[],
  field: string,
  query: string,
  scope: Scope,
  excludeAttemptId: string | null,
  limit: number,
): string[] {
  return rankByQuery(fieldCandidates(sessions, field, scope, excludeAttemptId), query, true).slice(
    0,
    limit,
  );
}

/**
 * Candidate "what was hard" tags derived from attempts by recency:
 * Pool 1: used with this activity; Pool 2: used with any activity.
 */
export function hardTagCandidates(sessions: readonly Session[], activity: string): string[] {
  const entries = newestAttempts(sessions);
  const pools: Pool[] = [({ attempt }) => attempt.activity === activity, () => true];
  const values: string[] = [];
  const seen = new Set<string>();
  for (const inPool of pools) {
    for (const entry of entries) {
      const tags = entry.attempt.hard;
      if (!tags || !inPool(entry)) continue;
      for (const tag of tags) {
        if (!tag || seen.has(tag)) continue;
        seen.add(tag);
        values.push(tag);
      }
    }
  }
  return values;
}

/**
 * Chips for "what was hard": selected tags always stay visible at the front of the row,
 * followed by matching history candidates (no backfill while typing).
 */
export function suggestHardTags(
  sessions: readonly Session[],
  activity: string,
  query: string,
  selected: readonly string[],
  limit: number,
): string[] {
  const selectedSet = new Set(selected);
  const candidates = hardTagCandidates(sessions, activity).filter((t) => !selectedSet.has(t));
  const ranked = rankByQuery(candidates, query, false);
  const remaining = Math.max(0, limit - selected.length);
  return [...selected, ...ranked.slice(0, remaining)];
}
