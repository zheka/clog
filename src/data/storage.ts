import type { Attempt, Outcome } from '../core/types';
import { isNewerVersion, validateBackup, VERSION_TAG } from './backup';

/** All app data lives under one key, shaped like a backup (without `exportedAt`). */
const STORAGE_KEY = 'clog';
/** Saved data past this size (in characters) gets a warning in the menu. */
export const SIZE_WARNING_CHARS = 1_000_000;

/**
 * The saved text as this window last read or wrote it. The app can be open in more than one
 * window at once (the installed app and a browser tab, say): when the saved text differs from
 * this, another window saved since, and this window's data is out of date.
 */
let lastSeen: string | null = null;

/** Another window of the app saved data this one can't use: reloading the app fixes it. */
export class OtherWindowError extends Error {}

export type LoadResult =
  | { ok: true; attempts: Attempt[]; outcomes: Outcome[] }
  /**
   * The saved data can't be used: `raw` is the saved text, unchanged. `newer`: a newer version
   * of the app saved it, so the data is fine and updating this app is the fix.
   */
  | { ok: false; problems: string[]; raw: string; newer: boolean };

/**
 * Reads saved data; starts empty when there is none. The data is checked like an import
 * (version, and consistency with the config); if it fails, nothing is loaded or changed.
 * (Future schema changes will migrate the data here, silently.)
 */
export function loadData(): LoadResult {
  const raw = localStorage.getItem(STORAGE_KEY);
  lastSeen = raw;
  return parse(raw);
}

/**
 * What another window of the app saved since this one last read or wrote the data, or null if
 * nothing changed. Throws when that data can't be used here (e.g. a newer version of the app
 * saved it): saving over it would lose it.
 */
export function loadChanges(): { attempts: Attempt[]; outcomes: Outcome[] } | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === lastSeen) return null;
  const result = parse(raw);
  if (!result.ok) {
    throw new OtherWindowError(
      `another window of the app saved data this one can't read. Reload the app.\n\n${result.problems[0]}`,
    );
  }
  lastSeen = raw;
  return { attempts: result.attempts, outcomes: result.outcomes };
}

function parse(raw: string | null): LoadResult {
  if (!raw) return { ok: true, attempts: [], outcomes: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      problems: [`not valid JSON: ${(err as Error).message}`],
      raw,
      newer: false,
    };
  }
  const problems = validateBackup(data);
  if (problems.length > 0) {
    const newer =
      typeof data === 'object' &&
      data !== null &&
      isNewerVersion((data as { version?: unknown }).version);
    return { ok: false, problems, raw, newer };
  }
  const { attempts, outcomes } = data as { attempts: Attempt[]; outcomes: Outcome[] };
  return { ok: true, attempts, outcomes };
}

export function saveData(attempts: Attempt[], outcomes: Outcome[]): void {
  const raw = JSON.stringify({ version: VERSION_TAG, outcomes, attempts });
  localStorage.setItem(STORAGE_KEY, raw);
  lastSeen = raw;
}

/** Deletes the saved data (start fresh). */
export function clearData(): void {
  localStorage.removeItem(STORAGE_KEY);
  lastSeen = null;
}

/** Size of the saved data, in characters (what `localStorage` counts). */
export function savedSize(): number {
  return localStorage.getItem(STORAGE_KEY)?.length ?? 0;
}
