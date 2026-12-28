import { effect } from '@preact/signals';
import { render } from 'preact';
import { browserStorage, STORAGE_KEY } from './data/storage';
import { requestPersistentStorage, setupUpdates } from './pwa';
import { createStore, storageFailure, type Store } from './store';
import { App, createNavigation, type Views } from './ui/App';
import { createAttemptForm } from './ui/attemptForm';
import { AttemptSheet } from './ui/AttemptSheet';
import { reported } from './ui/dom';
import { createMenuSheet } from './ui/MenuSheet';

const ac = new AbortController();
const { signal: abortSignal } = ac;

// iPhone (Safari/WebKit) applies :active styles, the tap feedback on chips and buttons, only
// when the page listens for touches; Android Chrome always does.
document.addEventListener('touchstart', () => {}, { passive: true, signal: abortSignal });

// Offline support and updates work even when the saved data can't be used.
const updates = setupUpdates();
requestPersistentStorage();

const cleanups: (() => void)[] = [];

function createViews(store: Store): Views {
  // Show what another window of the app (the installed app, a browser tab) saved: when it saves
  // while this one is open, and when this one comes back to the front (a window in the
  // background may not hear of saves). Data this window can't read shows the problem screen.
  window.addEventListener(
    'storage',
    (e) => {
      if (e.key === null || e.key === STORAGE_KEY) store.refresh();
    },
    { signal: abortSignal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'visible') store.refresh();
    },
    { signal: abortSignal },
  );

  const form = createAttemptForm(store);
  const nav = createNavigation(store, form);
  const menu = createMenuSheet(store, updates, nav.goHome);
  const stopCloseSheets = effect(() => {
    const screen = nav.route.value.screen;
    if (screen !== 'session') form.close();
    if (screen !== 'home') menu.close();
  });
  cleanups.push(nav.dispose, menu.dispose, stopCloseSheets);

  return {
    store,
    route: nav.route,
    locationEmpty: nav.locationEmpty,
    detailsExpanded: nav.detailsExpanded,
    toggleDetails: nav.toggleDetails,
    setLocationEmpty: nav.setLocationEmpty,
    setDraftStartedAt: nav.setDraftStartedAt,
    MenuSheet: menu.MenuSheet,
    AttemptSheet: () => <AttemptSheet form={form} />,
    openMenu: menu.open,
    openNewSession: nav.openNewSession,
    openSession: nav.openSession,
    promoteDraft: nav.promoteDraft,
    goHome: nav.goHome,
    openNewAttempt: () => {
      const current = nav.route.peek();
      if (current.screen === 'session' && current.sessionId) {
        nav.collapseDetails();
        form.openNew(current.sessionId);
      }
    },
    openEditAttempt: form.openEdit,
  };
}

let views: Views | null = null;
try {
  views = createViews(createStore(browserStorage));
} catch (err) {
  // The storage can't be read at all. The app doesn't start, so it can't overwrite saved data
  // that is merely unreadable for now; after allowing storage, a reload starts it.
  reported(storageFailure(err), "Can't read the saved data, so the app can't start");
}

const root = document.getElementById('app')!;
render(<App views={views} updates={updates} />, root);

/** Tears down listeners, effects, and the mounted tree (used between UI tests). */
export function dispose() {
  ac.abort();
  for (const fn of cleanups.splice(0)) fn();
  render(null, root);
}
