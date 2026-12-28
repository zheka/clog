import { config, type AppConfig } from '../config';
import { generateId, sortByTime } from './attempt';
import type { Rating, Session } from './types';

export const BEFORE_LABELS: Record<Rating, string> = {
  [-1]: 'weak',
  0: 'ok',
  1: 'strong',
};

export const AFTER_LABELS: Record<Rating, string> = {
  [-1]: 'easy',
  0: 'normal',
  1: 'hard',
};

export interface SessionInput {
  location: string;
  before?: Rating;
  after?: Rating;
  startedAt?: string;
}

export interface SessionPatch {
  location?: string;
  startedAt?: string;
  /** Pass `null` to clear, `undefined` to leave unchanged. */
  before?: Rating | null;
  /** Pass `null` to clear, `undefined` to leave unchanged. */
  after?: Rating | null;
}

export function createSession(input: SessionInput, now = new Date()): Session {
  const session: Session = {
    id: generateId(),
    startedAt: input.startedAt ?? now.toISOString(),
    location: input.location,
    attempts: [],
  };
  if (input.before !== undefined) session.before = input.before;
  if (input.after !== undefined) session.after = input.after;
  return session;
}

export function updateSession(session: Session, patch: SessionPatch): Session {
  const next: Session = {
    id: session.id,
    startedAt: patch.startedAt !== undefined ? patch.startedAt : session.startedAt,
    location: patch.location !== undefined ? patch.location : session.location,
    attempts: session.attempts,
  };
  const before = patch.before === null ? undefined : (patch.before ?? session.before);
  const after = patch.after === null ? undefined : (patch.after ?? session.after);
  if (before !== undefined) next.before = before;
  if (after !== undefined) next.after = after;
  return next;
}

/** Oldest first, with each session's attempts also oldest first. */
export function sortSessionsByTime(sessions: Session[]): Session[] {
  return [...sessions]
    .map((s) => ({ ...s, attempts: sortByTime(s.attempts) }))
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

/** Local calendar date with the year, e.g. "2026-12-27". */
export function localDay(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local date & time formatted for `<input type="datetime-local">`, e.g. "2026-12-27T10:50". */
export function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Parses a `<input type="datetime-local">` value in local time to an ISO string, or `null`. */
export function fromLocalDateTimeInput(value: string): string | null {
  const m = LOCAL_DATETIME.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  const d = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute
  ) {
    return null;
  }
  return d.toISOString();
}

/** Short local date without year, e.g. "Dec 27". */
export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** 24-hour local time, e.g. "14:05". */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Timestamp (ms) of the latest attempt in the session, or `startedAt` if empty. */
export function lastActivityTime(session: Session): number {
  let latest = Date.parse(session.startedAt);
  for (const a of session.attempts) {
    const t = Date.parse(a.loggedAt);
    if (t > latest) latest = t;
  }
  return latest;
}

/**
 * Whether a session is still open: `after` is unset and its last activity is within
 * `sameSessionHours`.
 */
export function isSessionActive(
  session: Session,
  now = new Date(),
  sameSessionHours = config.sameSessionHours,
): boolean {
  if (session.after !== undefined) return false;
  return now.getTime() - lastActivityTime(session) < sameSessionHours * 60 * 60 * 1000;
}

/**
 * The active session, if any: the latest session (by `startedAt`) when it is still active.
 */
export function getActiveSession(
  sessions: readonly Session[],
  now = new Date(),
  sameSessionHours = config.sameSessionHours,
): Session | null {
  if (sessions.length === 0) return null;
  let latest = sessions[0];
  for (let i = 1; i < sessions.length; i++) {
    if (Date.parse(sessions[i].startedAt) >= Date.parse(latest.startedAt)) {
      latest = sessions[i];
    }
  }
  return isSessionActive(latest, now, sameSessionHours) ? latest : null;
}

/** Distinct activities present in a session's attempts, ordered by config order. */
export function sessionActivities(session: Session, cfg: AppConfig = config): string[] {
  const present = new Set(session.attempts.map((a) => a.activity));
  const ordered: string[] = [];
  for (const a of cfg.activities) {
    if (present.has(a.name)) {
      ordered.push(a.name);
      present.delete(a.name);
    }
  }
  for (const rest of present) ordered.push(rest);
  return ordered;
}
