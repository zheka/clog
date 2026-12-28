/**
 * Shared setup for the UI tests (*.test.ts in this folder): they load index.html and the app in
 * jsdom, drive it like a user, and check the page. They pin down the app's behaviour so changes
 * to it are deliberate.
 */
import { afterEach, beforeEach, expect, vi } from 'vitest';
import indexHtml from '../../index.html?raw';
import styleCss from '../style.css?raw';

export const STORAGE_KEY = 'clog';
export const NOW = new Date('2026-12-27T12:00:00Z');

export type Raw = Record<string, unknown>;

/** querySelector that fails the test if nothing matches. */
export function q<T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`No element matches ${sel}`);
  return el;
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export const texts = (sel: string) =>
  [...document.querySelectorAll(sel)].map((e) => e.textContent.trim());
export const storedData = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
export const storedSessions = (): Raw[] => storedData().sessions ?? [];

export function type(id: string, value: string) {
  const el = $<HTMLInputElement>(id);
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

export function clickChip(containerId: string, text: string) {
  const chip = [...$(containerId).children].find((c) => c.textContent === text) as HTMLElement;
  expect(chip, `chip "${text}" in #${containerId}`).toBeTruthy();
  chip.click();
}

export function attempt(overrides: Raw = {}): Raw {
  return {
    id: 'a1',
    loggedAt: '2026-12-26T10:15:00.000Z',
    activity: 'boulder',
    grade: 'v4',
    outcome: 'flash',
    ...overrides,
  };
}

export function session(overrides: Raw = {}): Raw {
  return {
    id: 's1',
    startedAt: '2026-12-26T10:00:00.000Z',
    location: 'BW Ost',
    attempts: [attempt()],
    ...overrides,
  };
}

/** Stand-ins for the browser's alert() and confirm(), fresh for every test. */
export let alertMock: ReturnType<typeof vi.fn>;
export let confirmMock: ReturnType<typeof vi.fn>;

let disposeApp: (() => void) | undefined;

/** Lets any in-flight jsdom `history.back()` traversal + queued `popstate` task settle. */
async function flushHistory() {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

/**
 * Loads the app with saved sessions. `start(undefined)` = nothing saved (a fresh install).
 * `raw` items are written to localStorage as they are.
 */
export async function start(sessions?: unknown[], raw: Record<string, string> = {}) {
  disposeApp?.();
  disposeApp = undefined;
  await flushHistory();
  window.history.replaceState(null, '');

  document.body.innerHTML = new DOMParser().parseFromString(indexHtml, 'text/html').body.innerHTML;
  // Apply the real stylesheet, so tests can check what is actually visible.
  document.head.innerHTML = `<style>${styleCss}</style>`;
  localStorage.clear();
  for (const [key, value] of Object.entries(raw)) localStorage.setItem(key, value);
  if (sessions !== undefined) {
    const data = { version: 'clog 0.2.0', sessions };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }
  vi.resetModules();
  const mod = await import('../main');
  disposeApp = mod.dispose;
}

/** Call once at the top of each UI test file: a fixed clock and fresh alert/confirm stand-ins. */
export function useAppTestSetup() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    alertMock = vi.fn();
    confirmMock = vi.fn(() => true);
    vi.stubGlobal('alert', alertMock);
    vi.stubGlobal('confirm', confirmMock);
  });

  afterEach(async () => {
    disposeApp?.();
    disposeApp = undefined;
    await flushHistory();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}
