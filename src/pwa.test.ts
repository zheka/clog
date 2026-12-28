// @vitest-environment jsdom
import { effect } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';

const registerSW = vi.fn();
vi.mock('virtual:pwa-register', () => ({ registerSW }));

interface FakeWorker extends EventTarget {
  state: ServiceWorkerState;
}

/** A stand-in for the service worker registration: just what pwa.ts uses. */
interface FakeRegistration {
  update: () => Promise<unknown>;
  installing?: FakeWorker | null;
  waiting?: unknown;
}

function makeWorker(state: ServiceWorkerState = 'installing'): FakeWorker {
  const target = new EventTarget();
  return Object.assign(target, { state });
}

/** Loads pwa.ts as in a production build, with `reg` as the service worker registration. */
async function setup(reg: FakeRegistration, reload = vi.fn()) {
  vi.stubEnv('PROD', true);
  Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
  const updateSW = vi.fn();
  registerSW.mockImplementation((options) => {
    options.onRegisteredSW?.('/sw.js', reg as unknown as ServiceWorkerRegistration);
    return updateSW;
  });
  vi.resetModules();
  const { setupUpdates } = await import('./pwa');
  const updates = setupUpdates(reload);
  const seen: string[] = [];
  effect(() => void seen.push(updates.status.value));
  await vi.waitFor(() => expect(registerSW).toHaveBeenCalled());
  return { updates, updateSW, seen, options: registerSW.mock.calls[0][0] };
}

describe('updates', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    registerSW.mockReset();
  });

  it('is unavailable outside production builds', async () => {
    vi.resetModules();
    const { setupUpdates } = await import('./pwa');
    expect(setupUpdates().status.value).toBe('unavailable');
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('checks for a new version and reports when it is ready', async () => {
    const reg: FakeRegistration = { update: vi.fn(async () => {}), waiting: null };
    const { updates, seen } = await setup(reg);
    expect(updates.status.value).toBe('up-to-date');
    await updates.check();
    expect(seen).toEqual(['up-to-date', 'checking', 'up-to-date']);
    reg.waiting = {};
    await updates.check();
    expect(updates.status.value).toBe('ready');
  });

  it('becomes ready when a new version arrives in the background, and applies it on request', async () => {
    const { updates, updateSW, options } = await setup({ update: vi.fn(async () => {}) });
    updates.apply();
    expect(updateSW).not.toHaveBeenCalled(); // nothing to apply yet
    options.onNeedRefresh();
    expect(updates.status.value).toBe('ready');
    updates.apply();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('updates on request: checks first, then switches to the new version if one came', async () => {
    const reg: FakeRegistration = { update: vi.fn(async () => {}), waiting: {} };
    const { updates, updateSW } = await setup(reg);
    await updates.update();
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('reloads when nothing is waiting: another window may have installed the new version', async () => {
    const reg: FakeRegistration = { update: vi.fn(async () => {}), waiting: null };
    const reload = vi.fn();
    const { updates, updateSW } = await setup(reg, reload);
    await updates.update();
    expect(updateSW).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stays put when offline', async () => {
    const reload = vi.fn();
    const { updates } = await setup(
      { update: vi.fn(async () => Promise.reject(new Error('x'))) },
      reload,
    );
    await updates.update();
    expect(updates.status.value).toBe('offline');
    expect(reload).not.toHaveBeenCalled();
  });

  it('just reloads without a service worker', async () => {
    vi.resetModules();
    const { setupUpdates } = await import('./pwa');
    const reload = vi.fn();
    await setupUpdates(reload).update();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('updates a waiting version right away, without checking', async () => {
    const reg: FakeRegistration = { update: vi.fn(async () => {}) };
    const { updates, updateSW, options } = await setup(reg);
    options.onNeedRefresh();
    await updates.update();
    expect(reg.update).not.toHaveBeenCalled();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('reports a failed check as offline', async () => {
    const { updates } = await setup({ update: vi.fn(async () => Promise.reject(new Error('x'))) });
    await updates.check();
    expect(updates.status.value).toBe('offline');
  });

  it('waits for an installing service worker to finish before applying on update()', async () => {
    const worker = makeWorker('installing');
    const reg: FakeRegistration = {
      update: vi.fn(async () => {
        reg.installing = worker;
      }),
      waiting: null,
    };
    const reload = vi.fn();
    const { updates, updateSW } = await setup(reg, reload);

    const pending = updates.update();
    await vi.waitFor(() => expect(reg.update).toHaveBeenCalledTimes(1));
    expect(updates.status.value).toBe('checking');
    expect(reload).not.toHaveBeenCalled();

    worker.state = 'installed';
    reg.installing = null;
    reg.waiting = worker;
    worker.dispatchEvent(new Event('statechange'));
    await pending;

    expect(updates.status.value).toBe('ready');
    expect(updateSW).toHaveBeenCalledWith(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports offline and does not reload if an installing worker becomes redundant', async () => {
    const worker = makeWorker('installing');
    const reg: FakeRegistration = {
      update: vi.fn(async () => {
        reg.installing = worker;
      }),
      waiting: null,
    };
    const reload = vi.fn();
    const { updates } = await setup(reg, reload);

    const pending = updates.update();
    await vi.waitFor(() => expect(reg.update).toHaveBeenCalledTimes(1));
    worker.state = 'redundant';
    reg.installing = null;
    worker.dispatchEvent(new Event('statechange'));
    await pending;

    expect(updates.status.value).toBe('offline');
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits for initial SW registration before running update()', async () => {
    vi.stubEnv('PROD', true);
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
    let onRegistered: ((url: string, reg: ServiceWorkerRegistration) => void) | undefined;
    registerSW.mockImplementation((options) => {
      onRegistered = options.onRegisteredSW;
      return vi.fn();
    });
    vi.resetModules();
    const { setupUpdates } = await import('./pwa');
    const reload = vi.fn();
    const updates = setupUpdates(reload);

    const pending = updates.update();
    await vi.waitFor(() => expect(onRegistered).toBeDefined());
    expect(reload).not.toHaveBeenCalled();

    const offlineReg: FakeRegistration = {
      update: vi.fn(async () => Promise.reject(new Error('offline'))),
    };
    onRegistered!('/sw.js', offlineReg as unknown as ServiceWorkerRegistration);
    await pending;

    expect(updates.status.value).toBe('offline');
    expect(reload).not.toHaveBeenCalled();
  });
});
