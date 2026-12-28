import { render } from 'preact';
import { browserStorage, STORAGE_KEY } from './data/storage';
import { requestPersistentStorage, setupUpdates } from './pwa';
import { createStore, storageFailure, type Store } from './store';
import { App, createNavigation, type Views } from './ui/App';
import { createAttemptForm } from './ui/attemptForm';
import { AttemptSheet } from './ui/AttemptSheet';
import { reported } from './ui/dom';
import { createMenuSheet } from './ui/MenuSheet';

// iPhone (Safari/WebKit) applies :active styles, the tap feedback on chips and buttons, only
// when the page listens for touches; Android Chrome always does.
document.addEventListener('touchstart', () => {}, { passive: true });

// Offline support and updates work even when the saved data can't be used.
const updates = setupUpdates();
requestPersistentStorage();

function createViews(store: Store): Views {
  // Show what another window of the app (the installed app, a browser tab) saved: when it saves
  // while this one is open, and when this one comes back to the front (a window in the
  // background may not hear of saves). Data this window can't read shows the problem screen.
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === STORAGE_KEY) store.refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') store.refresh();
  });

  const nav = createNavigation(store);
  const form = createAttemptForm(store);
  const menu = createMenuSheet(store, updates, nav.goHome);

  return {
    store,
    route: nav.route,
    locationEmpty: nav.locationEmpty,
    MenuSheet: menu.MenuSheet,
    AttemptSheet: () => <AttemptSheet form={form} />,
    openMenu: menu.open,
    openNewSession: nav.openNewSession,
    openSession: nav.openSession,
    goHome: nav.goHome,
    openNewAttempt: () => {
      const current = nav.route.peek();
      if (current.screen === 'session' && current.sessionId) {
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

render(<App views={views} updates={updates} />, document.getElementById('app')!);
