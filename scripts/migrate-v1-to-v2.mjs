#!/usr/bin/env node
/**
 * One-time migration script: converts a `clog 0.1.x` JSON backup into a `clog 0.2.0` backup.
 *
 * Rules (docs/design.md):
 * - Consecutive same-day, same-location attempts group into sessions (`startedAt` = first
 *   attempt's `loggedAt`; `before` and `after` omitted).
 * - `success` outcomes keep `onsight` (route), `flash`, `send` (other `success` -> `send`).
 * - `work` outcomes (`working`, `bailed off`, …) map to `working`.
 * - All `failure` outcomes move as-is to `outcome: "fail"` + `hard: [name]`.
 *
 * Usage:
 *   node scripts/migrate-v1-to-v2.mjs <input-v1.json> [output-v2.json]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function cleanText(text) {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function normalizeName(text) {
  return cleanText(text).toLowerCase();
}

function localDay(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const V1_VERSION = /^clog 0\.1\.\d+$/;
const SKIP_ATTEMPT_KEYS = new Set(['id', 'loggedAt', 'activity', 'location', 'outcome']);

export function migrateV1ToV2(v1Data, now = new Date()) {
  if (!v1Data || typeof v1Data !== 'object' || Array.isArray(v1Data)) {
    throw new Error('Input is not a JSON object');
  }
  if (typeof v1Data.version !== 'string' || !V1_VERSION.test(v1Data.version)) {
    throw new Error(`Expected clog 0.1.x backup version, got ${JSON.stringify(v1Data.version)}`);
  }
  if (!Array.isArray(v1Data.outcomes)) {
    throw new Error('Missing "outcomes" array in 0.1.x backup');
  }
  if (!Array.isArray(v1Data.attempts)) {
    throw new Error('Missing "attempts" array in 0.1.x backup');
  }

  const categoryByOutcome = new Map();
  for (const o of v1Data.outcomes) {
    if (o && typeof o.name === 'string' && typeof o.category === 'string') {
      categoryByOutcome.set(normalizeName(o.name), o.category);
    }
  }

  const sorted = [...v1Data.attempts].sort(
    (a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt),
  );

  const sessions = [];
  let current = null;
  let currentKey = '';

  for (const raw of sorted) {
    const location = cleanText(String(raw.location ?? ''));
    const day = localDay(raw.loggedAt);
    const key = JSON.stringify([day, location]);

    if (!current || currentKey !== key) {
      current = {
        id: crypto.randomUUID(),
        startedAt: raw.loggedAt,
        location,
        attempts: [],
      };
      currentKey = key;
      sessions.push(current);
    }

    const rawOutcome = normalizeName(String(raw.outcome ?? ''));
    const category = categoryByOutcome.get(rawOutcome);
    if (!category) {
      throw new Error(`Attempt ${raw.id}: unknown outcome "${raw.outcome}"`);
    }

    let outcome;
    let hard;
    if (category === 'success') {
      if (rawOutcome === 'onsight') {
        outcome = raw.activity === 'route' ? 'onsight' : 'flash';
      } else if (rawOutcome === 'flash' || rawOutcome === 'send') {
        outcome = rawOutcome;
      } else {
        outcome = 'send';
      }
    } else if (category === 'work') {
      outcome = 'working';
    } else if (category === 'failure') {
      outcome = 'fail';
      hard = [rawOutcome];
    } else {
      throw new Error(`Attempt ${raw.id}: unknown category "${category}" for "${rawOutcome}"`);
    }

    const attempt = {
      id: raw.id,
      loggedAt: raw.loggedAt,
      activity: raw.activity,
    };
    for (const [k, v] of Object.entries(raw)) {
      if (SKIP_ATTEMPT_KEYS.has(k)) continue;
      if (typeof v === 'string') {
        const cleaned = cleanText(v);
        if (cleaned !== '') attempt[k] = cleaned;
      }
    }
    attempt.outcome = outcome;
    if (hard) attempt.hard = hard;

    current.attempts.push(attempt);
  }

  return {
    version: 'clog 0.2.0',
    exportedAt: now.toISOString(),
    sessions,
  };
}

function main() {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath) {
    console.error('Usage: node scripts/migrate-v1-to-v2.mjs <input-v1.json> [output-v2.json]');
    process.exit(1);
  }

  const rawText = fs.readFileSync(inputPath, 'utf8');
  const v1 = JSON.parse(rawText);
  const v2 = migrateV1ToV2(v1);
  const json = JSON.stringify(v2, null, 2) + '\n';

  const totalAttempts = v2.sessions.reduce((sum, s) => sum + s.attempts.length, 0);
  if (outputPath) {
    fs.writeFileSync(outputPath, json, 'utf8');
    console.error(
      `Migrated ${totalAttempts} attempts into ${v2.sessions.length} sessions -> ${outputPath}`,
    );
  } else {
    process.stdout.write(json);
    console.error(`Migrated ${totalAttempts} attempts into ${v2.sessions.length} sessions`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main();
}
