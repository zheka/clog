import { signal, type ReadonlySignal } from '@preact/signals';

/**
 * Offline support and updates for the installed app (production builds only).
 * A new version is downloaded in the background and waits; it takes over on the next launch,
 * or immediately when the user taps "Update" in the menu. The app never reloads by itself.
 */

export type UpdateStatus =
  | 'unavailable' // dev server, tests, or a browser without service workers
  | 'up-to-date'
  | 'checking'
  | 'ready' // a new version is downloaded and waiting
  | 'offline';

export interface Updates {
  readonly status: ReadonlySignal<UpdateStatus>;
  /** Looks for a new version now. */
  check(): Promise<void>;
  /** Switches to the waiting new version (reloads the page). */
  apply(): void;
  /**
   * Gets the newest version now: switches to a waiting one; otherwise checks, and reloads the
   * page, which loads the newest version (another window may already have installed it, so
   * nothing is waiting here). Offline, it stays (status `offline`). Without a service worker
   * (dev, tests), just reloads.
   */
  update(): Promise<void>;
}

function waitForInstall(worker: ServiceWorker): Promise<void> {
  if (worker.state !== 'installing') return Promise.resolve();
  return new Promise((resolve) => {
    const onStateChange = () => {
      if (worker.state !== 'installing') {
        worker.removeEventListener('statechange', onStateChange);
        resolve();
      }
    };
    worker.addEventListener('statechange', onStateChange);
  });
}

export function setupUpdates(reload = () => location.reload()): Updates {
  const status = signal<UpdateStatus>('unavailable');
  let registration: ServiceWorkerRegistration | undefined;
  let updateSW: ((reload?: boolean) => Promise<void>) | undefined;
  let registered: Promise<void> | undefined;
  let inFlight: Promise<void> | null = null;
  const set = (next: UpdateStatus) => (status.value = next);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    let resolveRegistered!: () => void;
    registered = new Promise<void>((resolve) => {
      resolveRegistered = resolve;
    });
    set('up-to-date');
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        updateSW = registerSW({
          onNeedRefresh: () => set('ready'),
          onRegisteredSW: (_url, reg) => {
            registration = reg;
            if (!reg && status.value !== 'ready') set('unavailable');
            resolveRegistered();
          },
          onRegisterError: () => {
            set('unavailable');
            resolveRegistered();
          },
        });
      })
      .catch(() => {
        set('unavailable');
        resolveRegistered();
      });
  }

  async function runCheck() {
    if (!registered || status.peek() === 'ready') return;
    set('checking');
    await registered;
    if (status.peek() === 'ready') return;
    if (!registration) {
      if (status.peek() === 'checking') set('unavailable');
      return;
    }
    try {
      await registration.update();
      const installing = registration.installing;
      if (installing) {
        await waitForInstall(installing);
        if (
          status.peek() === 'checking' &&
          installing.state === 'redundant' &&
          !registration.waiting
        ) {
          set('offline');
          return;
        }
      }
      if (status.peek() === 'checking') set(registration.waiting ? 'ready' : 'up-to-date');
    } catch {
      set('offline');
    }
  }

  function check() {
    if (!registered || status.value === 'ready') return Promise.resolve();
    if (!inFlight) {
      inFlight = runCheck().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  function apply() {
    if (status.value === 'ready') updateSW?.(true);
  }

  return {
    status,
    check,
    apply,
    async update() {
      if (status.value !== 'ready' && status.value !== 'unavailable') await check();
      if (status.value === 'ready') apply();
      else if (status.value !== 'offline') reload();
    },
  };
}

/** Asks the browser not to clear the app's data when the device runs low on storage. */
export function requestPersistentStorage(): void {
  navigator.storage?.persist?.().catch(() => {});
}
