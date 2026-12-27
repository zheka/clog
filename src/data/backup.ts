import { config, findActivity, findOutcome, type AppConfig } from '../config';
import { sortSessionsByTime } from '../core/sessions';
import { cleanText, normalizeName } from '../core/text';
import { FIXED_KEYS, RATINGS, SESSION_KEYS, type Rating, type Session } from '../core/types';

/** Schema version of backups and saved data (see "Versioning" in docs/design.md). */
export const SCHEMA_VERSION = '0.2.0';
export const VERSION_TAG = `clog ${SCHEMA_VERSION}`;

export interface Backup {
  version: string;
  exportedAt: string;
  sessions: Session[];
}

export function createBackup(sessions: Session[], now = new Date()): Backup {
  return {
    version: VERSION_TAG,
    exportedAt: now.toISOString(),
    sessions,
  };
}

export function backupFileName(now = new Date()): string {
  return `clog_backup_${now.toISOString().slice(0, 10)}.json`;
}

/** An import refused because the file has problems; `message` lists them. */
export class BackupError extends Error {
  constructor(readonly problems: string[]) {
    const shown = problems.slice(0, 10).map((p) => `  ${p}`);
    if (problems.length > 10) shown.push(`  …and ${problems.length - 10} more`);
    const count = problems.length === 1 ? '1 problem' : `${problems.length} problems`;
    super(`Import refused: ${count}\n${shown.join('\n')}`);
    this.name = 'BackupError';
  }
}

const VERSION_PATTERN = /^clog (\d+)\.(\d+)\.(\d+)$/;
const OURS = SCHEMA_VERSION.split('.').map(Number);

/** [major, minor, patch] of a clog version, or null if it isn't one. */
function parseVersion(version: unknown): number[] | null {
  const match = typeof version === 'string' ? VERSION_PATTERN.exec(version) : null;
  return match ? match.slice(1).map(Number) : null;
}

/** Whether a version was written by a newer app than this one (updating the app reads it). */
export function isNewerVersion(version: unknown): boolean {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  const [major, minor, patch] = parsed;
  return (
    major > OURS[0] ||
    (major === OURS[0] && minor > OURS[1]) ||
    (major === OURS[0] && minor === OURS[1] && patch > OURS[2])
  );
}

/** Why a version can't be read by this app, or null if it can. */
export function versionProblem(version: unknown): string | null {
  const parsed = parseVersion(version);
  if (!parsed) {
    return `version ${JSON.stringify(version)} is not a clog backup version (expected "${VERSION_TAG}"); convert old files first`;
  }
  const [major, minor] = parsed;
  if (isNewerVersion(version))
    return `version "${version}" is newer than this app (${VERSION_TAG}); update the app`;
  if (major !== OURS[0] || minor !== OURS[1]) {
    return `version "${version}" is older than this app (${VERSION_TAG}); upgrade the file first`;
  }
  return null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const REQUIRED_ATTEMPT_STRINGS = ['id', 'loggedAt', 'activity', 'outcome'] as const;
const SESSION_KEY_SET = new Set<string>(SESSION_KEYS);
const FIXED_KEY_SET = new Set<string>(FIXED_KEYS);

/** Every problem in parsed backup data, checked against the current config; empty when valid. */
export function validateBackup(data: unknown, cfg: AppConfig = config): string[] {
  if (!isObject(data)) return ['the file is not a clog backup (expected a JSON object)'];
  const versionError = versionProblem(data.version);
  if (versionError) return [versionError];

  const problems: string[] = [];
  if (!Array.isArray(data.sessions)) {
    problems.push('"sessions" must be a list');
    return problems;
  }

  const sessionIds = new Set<string>();
  const attemptIds = new Set<string>();

  data.sessions.forEach((s, si) => {
    const sNum = si + 1;
    if (!isObject(s)) {
      problems.push(`session #${sNum}: not an object`);
      return;
    }
    const sLabel = `session #${sNum}${typeof s.id === 'string' && s.id ? ` (id ${s.id.slice(0, 8)}…)` : ''}`;

    for (const key of Object.keys(s)) {
      if (!SESSION_KEY_SET.has(key)) problems.push(`${sLabel}: unknown field "${key}"`);
    }

    if (typeof s.id !== 'string' || s.id === '') {
      problems.push(`${sLabel}: missing id`);
    } else {
      if (sessionIds.has(s.id)) problems.push(`${sLabel}: duplicate id`);
      sessionIds.add(s.id);
    }

    if (typeof s.startedAt !== 'string' || s.startedAt === '') {
      problems.push(`${sLabel}: missing startedAt`);
    } else if (Number.isNaN(Date.parse(s.startedAt))) {
      problems.push(`${sLabel}: startedAt "${s.startedAt}" is not a valid time`);
    }

    if (typeof s.location !== 'string' || s.location === '') {
      problems.push(`${sLabel}: missing location`);
    } else if (cleanText(s.location) !== s.location) {
      problems.push(`${sLabel}: location "${s.location}" is not cleaned (extra spaces?)`);
    }

    if (s.before !== undefined && !RATINGS.includes(s.before as Rating)) {
      problems.push(`${sLabel}: before must be -1, 0, or 1 (got ${JSON.stringify(s.before)})`);
    }
    if (s.after !== undefined && !RATINGS.includes(s.after as Rating)) {
      problems.push(`${sLabel}: after must be -1, 0, or 1 (got ${JSON.stringify(s.after)})`);
    }

    if (!Array.isArray(s.attempts)) {
      problems.push(`${sLabel}: "attempts" must be a list`);
      return;
    }

    s.attempts.forEach((a, ai) => {
      const aNum = ai + 1;
      if (!isObject(a)) {
        problems.push(`session #${sNum}, attempt #${aNum}: not an object`);
        return;
      }
      const aLabel = `session #${sNum}, attempt #${aNum}${typeof a.id === 'string' && a.id ? ` (id ${a.id.slice(0, 8)}…)` : ''}`;

      for (const key of REQUIRED_ATTEMPT_STRINGS) {
        if (typeof a[key] !== 'string' || a[key] === '') {
          problems.push(`${aLabel}: missing ${key}`);
        }
      }

      if (typeof a.id === 'string' && a.id) {
        if (attemptIds.has(a.id)) problems.push(`${aLabel}: duplicate id`);
        attemptIds.add(a.id);
      }

      if (typeof a.loggedAt === 'string' && a.loggedAt && Number.isNaN(Date.parse(a.loggedAt))) {
        problems.push(`${aLabel}: loggedAt "${a.loggedAt}" is not a valid time`);
      }

      const activityCfg =
        typeof a.activity === 'string' && a.activity ? findActivity(a.activity, cfg) : undefined;
      if (typeof a.activity === 'string' && a.activity && !activityCfg) {
        problems.push(`${aLabel}: unknown activity "${a.activity}"`);
      }

      if (typeof a.outcome === 'string' && a.outcome) {
        const validOutcome = activityCfg
          ? activityCfg.outcomes.includes(a.outcome)
          : Boolean(findOutcome(a.outcome, cfg));
        if (!validOutcome) {
          problems.push(`${aLabel}: outcome "${a.outcome}" is not valid`);
        }
      }

      if ('hard' in a && a.hard !== undefined) {
        if (!Array.isArray(a.hard)) {
          problems.push(`${aLabel}: hard must be a list of tags`);
        } else if (a.hard.length === 0) {
          problems.push(`${aLabel}: hard must not be empty (omit when empty)`);
        } else {
          const seenTags = new Set<string>();
          for (const tag of a.hard) {
            if (typeof tag !== 'string' || tag === '') {
              problems.push(
                `${aLabel}: hard tag must be non-empty text (got ${JSON.stringify(tag)})`,
              );
            } else if (normalizeName(tag) !== tag) {
              problems.push(
                `${aLabel}: hard tag "${tag}" is not normalised (expected "${normalizeName(tag)}")`,
              );
            } else if (seenTags.has(tag)) {
              problems.push(`${aLabel}: duplicate hard tag "${tag}"`);
            } else {
              seenTags.add(tag);
            }
          }
        }
      }

      for (const [key, value] of Object.entries(a)) {
        if (FIXED_KEY_SET.has(key)) continue;
        if (!(key in cfg.fields)) {
          problems.push(`${aLabel}: unknown field "${key}"`);
        } else if (typeof value !== 'string') {
          problems.push(`${aLabel}: ${key} must be text (got ${JSON.stringify(value)})`);
        } else if (cleanText(value) !== value) {
          problems.push(`${aLabel}: ${key} "${value}" is not cleaned (extra spaces?)`);
        }
      }
    });
  });

  return problems;
}

/**
 * Reads a backup file strictly: all-or-nothing, nothing is fixed silently.
 * Throws BackupError listing every problem (or a SyntaxError for invalid JSON).
 * Returns sessions (and nested attempts) oldest first.
 */
export function parseBackup(text: string): { sessions: Session[] } {
  const data: unknown = JSON.parse(text);
  const problems = validateBackup(data);
  if (problems.length > 0) throw new BackupError(problems);
  const backup = data as Backup;
  return { sessions: sortSessionsByTime(backup.sessions) };
}
