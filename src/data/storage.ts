import { sortSessionsByTime } from '../core/sessions';
import type { Session } from '../core/types';
import { isNewerVersion, validateBackup, VERSION_TAG } from './backup';

/** All app data lives under one key, shaped like a backup (without `exportedAt`). */
export const STORAGE_KEY = 'clog';
/** Saved data past this size (in characters) gets a warning in the menu. */
export const SIZE_WARNING_CHARS = 1_000_000;

/** Where the saved text lives. Each call may throw (storage blocked, or full on write). */
export interface SavedText {
  read(): string | null;
  write(raw: string): void;
  remove(): void;
}

/** The browser's `localStorage`, shared by every window of the app. */
export const browserStorage: SavedText = {
  read: () => localStorage.getItem(STORAGE_KEY),
  write: (raw) => localStorage.setItem(STORAGE_KEY, raw),
  remove: () => localStorage.removeItem(STORAGE_KEY),
};

/** Size of the saved data, in characters (what `localStorage` counts), or `null` if unreadable. */
export function savedSize(): number | null {
  try {
    return localStorage.getItem(STORAGE_KEY)?.length ?? 0;
  } catch {
    return null;
  }
}

export type ParseResult =
  | { ok: true; sessions: Session[] }
  /**
   * The saved data can't be used: `raw` is the saved text, unchanged. `newer`: a newer version
   * of the app saved it, so the data is fine and updating this app is the fix.
   */
  | { ok: false; problems: string[]; raw: string; newer: boolean };

/**
 * Reads saved text; nothing saved is empty data. The data is checked like an import (version,
 * and consistency with the config).
 */
export function parseSaved(raw: string | null): ParseResult {
  if (!raw) return { ok: true, sessions: [] };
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
    const version = (data as { version?: unknown } | null)?.version;
    return { ok: false, problems, raw, newer: isNewerVersion(version) };
  }
  const { sessions } = data as { sessions: Session[] };
  return { ok: true, sessions: sortSessionsByTime(sessions) };
}

export function serialize(sessions: Session[]): string {
  return JSON.stringify({ version: VERSION_TAG, sessions });
}
