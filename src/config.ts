/**
 * App configuration: what the app offers (activities, activity fields, fixed outcomes, constants).
 * Edit here, run `npm test` (src/config.test.ts checks the rules), push.
 *
 * Renaming or removing an activity, field, or outcome that saved data uses needs a migration of
 * the data: see docs/design.md.
 */
import { CATEGORIES, RESERVED_KEYS, type Category, type Outcome } from './core/types';
import { normalizeName } from './core/text';

/** Properties of an activity field. None yet; display options come when needed. */
export type FieldConfig = Record<string, never>;

export interface ActivityConfig {
  /** Shown on tabs and badges; stored in each attempt's `activity`. */
  name: string;
  /** The activity's own fields, in form order (each defined in `fields`). */
  fields: string[];
  /** Fixed outcomes offered for this activity, in button order (each defined in `outcomes`). */
  outcomes: string[];
}

export interface AppConfig {
  /** Each activity field, defined once. Its name is the key in the attempt record. */
  fields: Record<string, FieldConfig>;
  /** Fixed outcomes and their categories. */
  outcomes: Outcome[];
  /** In tab order. */
  activities: ActivityConfig[];
  /** Inactivity window (hours) after which an open session auto-closes. */
  sameSessionHours: number;
  /** Most chips in one chip row (the row is a single line that scrolls sideways). */
  maxChips: number;
}

export const config: AppConfig = {
  fields: {
    grade: {},
    angle: {},
  },
  outcomes: [
    { name: 'onsight', category: 'success' },
    { name: 'flash', category: 'success' },
    { name: 'send', category: 'success' },
    { name: 'fail', category: 'failure' },
    { name: 'working', category: 'work' },
  ],
  activities: [
    { name: 'boulder', fields: ['grade'], outcomes: ['flash', 'send', 'fail', 'working'] },
    {
      name: 'route',
      fields: ['grade'],
      outcomes: ['onsight', 'flash', 'send', 'fail', 'working'],
    },
    { name: 'kilter', fields: ['angle', 'grade'], outcomes: ['flash', 'send', 'fail', 'working'] },
  ],
  sameSessionHours: 4,
  maxChips: 8,
};

export function findActivity(name: string, cfg: AppConfig = config): ActivityConfig | undefined {
  return cfg.activities.find((a) => a.name === name);
}

export function findOutcome(name: string, cfg: AppConfig = config): Outcome | undefined {
  return cfg.outcomes.find((o) => o.name === name);
}

/** Category of an outcome name; defaults to `'work'` as a safety net. */
export function outcomeCategory(name: string, cfg: AppConfig = config): Category {
  return findOutcome(name, cfg)?.category ?? 'work';
}

const FIELD_NAME = /^[a-z][a-z0-9]*$/;

/** Problems with a configuration; empty when valid. */
export function validateConfig(cfg: AppConfig): string[] {
  const problems: string[] = [];
  for (const field of Object.keys(cfg.fields)) {
    if (!FIELD_NAME.test(field)) {
      problems.push(`field "${field}": use lowercase letters and digits, starting with a letter`);
    }
    if (RESERVED_KEYS.includes(field)) problems.push(`field "${field}": name is reserved`);
  }

  if (cfg.outcomes.length === 0) problems.push('no outcomes');
  const outcomeNames = new Set<string>();
  for (const outcome of cfg.outcomes) {
    const label = `outcome "${outcome.name}"`;
    if (!outcome.name || normalizeName(outcome.name) !== outcome.name) {
      problems.push(`${label}: name must be normalised (lowercase, single spaces)`);
    }
    if (outcomeNames.has(outcome.name)) problems.push(`${label}: duplicate name`);
    outcomeNames.add(outcome.name);
    if (!CATEGORIES.includes(outcome.category)) {
      problems.push(`${label}: category must be one of ${CATEGORIES.join(', ')}`);
    }
  }

  if (cfg.activities.length === 0) problems.push('no activities');
  const names = new Set<string>();
  for (const activity of cfg.activities) {
    const label = `activity "${activity.name}"`;
    if (!activity.name || normalizeName(activity.name) !== activity.name) {
      problems.push(`${label}: name must be normalised (lowercase, single spaces)`);
    }
    if (names.has(activity.name)) problems.push(`${label}: duplicate name`);
    names.add(activity.name);
    const seenFields = new Set<string>();
    for (const field of activity.fields) {
      if (!Object.hasOwn(cfg.fields, field))
        problems.push(`${label}: field "${field}" is not defined`);
      if (seenFields.has(field)) problems.push(`${label}: field "${field}" listed twice`);
      seenFields.add(field);
    }
    if (activity.outcomes.length === 0) problems.push(`${label}: no outcomes`);
    const seenOutcomes = new Set<string>();
    for (const outcome of activity.outcomes) {
      if (!outcomeNames.has(outcome))
        problems.push(`${label}: outcome "${outcome}" is not defined`);
      if (seenOutcomes.has(outcome)) problems.push(`${label}: outcome "${outcome}" listed twice`);
      seenOutcomes.add(outcome);
    }
  }
  if (!(cfg.sameSessionHours > 0)) problems.push('sameSessionHours must be positive');
  if (!(cfg.maxChips >= 1)) problems.push('maxChips must be at least 1');
  return problems;
}
