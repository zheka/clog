// @vitest-environment jsdom
/** UI tests: Saved data that cannot be used: the problem screen. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  $,
  alertMock,
  attempt,
  session,
  start,
  storedSessions,
  type,
  useAppTestSetup,
} from './test-app';

useAppTestSetup();

describe('saved data that cannot be used', () => {
  const valid = { version: 'clog 0.2.0', sessions: [session()] };
  const problemsShown = () => $('problemList').textContent;
  const inProblemMode = () =>
    !$('problemScreen').hidden && document.body.classList.contains('problem-mode');

  afterEach(() => document.body.classList.remove('problem-mode'));

  it('shows the problem screen instead of the app', async () => {
    await start(undefined, {
      clog: JSON.stringify({
        ...valid,
        sessions: [session({ attempts: [attempt({ activity: 'kilterboard' })] })],
      }),
    });
    expect(inProblemMode()).toBe(true);
    expect(problemsShown()).toBe('session #1, attempt #1 (id a1…): unknown activity "kilterboard"');
    $('newSessionBtn').click();
    expect($('sessionScreen')).toBeNull();
  });

  it('lists every kind of problem: invalid JSON, old version, invalid outcome', async () => {
    await start(undefined, { clog: '{oops' });
    expect(problemsShown()).toMatch(/^not valid JSON/);
    await start(undefined, {
      clog: JSON.stringify({ version: 'clog 0.1.0', outcomes: [], attempts: [] }),
    });
    expect(problemsShown()).toMatch(/^version "clog 0\.1\.0" is older than this app/);
    await start(undefined, {
      clog: JSON.stringify({
        ...valid,
        sessions: [session({ attempts: [attempt({ outcome: 'mystery' })] })],
      }),
    });
    expect(problemsShown()).toBe('session #1, attempt #1 (id a1…): outcome "mystery" is not valid');
  });

  const visible = (id: string) => getComputedStyle($(id)).display !== 'none';

  it('is not visible for valid or missing data, and the app is', async () => {
    await start([session()]);
    expect(visible('problemScreen')).toBe(false);
    expect(visible('mainContent')).toBe(true);
    await start(undefined);
    expect(visible('problemScreen')).toBe(false);
  });

  it('says so in a popup when storage cannot be read, and does not start', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access is denied.', 'SecurityError');
    });
    await start([session()]);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock.mock.calls[0][0]).toMatch(
      /^Can't read the saved data, so the app can't start: Access is denied\./,
    );
    expect($('problemScreen').hidden).toBe(true);
    expect($('homeScreen')).toBeNull();
  });

  it('saved by a newer version: offers Update app, never Start fresh', async () => {
    await start(undefined, { clog: JSON.stringify({ ...valid, version: 'clog 0.3.0' }) });
    expect(inProblemMode()).toBe(true);
    expect($('problemScreen').querySelector('h2')!.textContent).toBe(
      'Saved by a newer version of the app',
    );
    expect(problemsShown()).toMatch(/^version "clog 0\.3\.0" is newer than this app/);
    expect(visible('updateAppBtn')).toBe(true);
    expect(visible('downloadSavedDataBtn')).toBe(true);
    expect($('startFreshBtn')).toBeNull();
  });

  it('downloads the saved data unchanged and keeps it', async () => {
    const raw = '{oops';
    let blob: Blob | undefined;
    let name: string | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      name = this.getAttribute('download') ?? undefined;
    });
    await start(undefined, { clog: raw });
    $('downloadSavedDataBtn').click();
    expect(name).toBe('clog_saved_data_2026-12-27.json');
    expect(await blob!.text()).toBe(raw);
    expect(localStorage.getItem('clog')).toBe(raw);
    expect(inProblemMode()).toBe(true);
  });

  it('starts fresh only on the second tap, then works normally', async () => {
    await start(undefined, { clog: '{oops' });
    const button = $('startFreshBtn');
    button.click();
    expect(button.textContent).toBe('Tap again to delete saved data');
    expect(localStorage.getItem('clog')).toBe('{oops');
    expect(inProblemMode()).toBe(true);

    button.click();
    expect(inProblemMode()).toBe(false);
    expect(localStorage.getItem('clog')).toBeNull();
    expect($('homeScreen').textContent).toContain('No sessions logged yet.');

    // logging works again
    $('newSessionBtn').click();
    type('sessionLocationInput', 'Gym');
    expect(storedSessions()).toHaveLength(1);
  });
});
