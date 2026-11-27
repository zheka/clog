import { signal } from '@preact/signals';
import { render } from 'preact';
import type { Attempt, Outcome } from './core/types';
import { clearData, loadChanges, loadData, saveData, type LoadResult } from './data/storage';
import { requestPersistentStorage, setupUpdates } from './pwa';
import { createStore } from './store';
import { App, type Views } from './ui/App';
import { createAttemptForm } from './ui/attemptForm';
import { AttemptSheet } from './ui/AttemptSheet';
import { createHistoryView } from './ui/HistoryView';
import { createMenuSheet } from './ui/MenuSheet';
import { alertStorageProblem } from './ui/dom';
import { showProblemScreen } from './ui/ProblemScreen';

// iPhone (Safari/WebKit) applies :active styles, the tap feedback on chips and buttons, only
// when the page listens for touches; Android Chrome always does.
document.addEventListener('touchstart', () => {}, { passive: true });

// Offline support and updates work even when the saved data can't be used.
const updates = setupUpdates();
requestPersistentStorage();

const views = signal<Views | null>(null);

function startApp(data: { attempts: Attempt[]; outcomes: Outcome[] }) {
  const store = createStore(data, (state) => saveData(state.attempts, state.outcomes), loadChanges);
  // Show what another window of the app (the installed app, a browser tab) saved: when it saves
  // while this one is open, and when this one comes back to the front (a window in the
  // background may not hear of saves). Saved data this window can't read is left alone here;
  // a change made in this window then says so (see loadChanges).
  const refresh = () => {
    try {
      store.refresh();
    } catch {
      // see above
    }
  };
  window.addEventListener('storage', refresh);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  const form = createAttemptForm(store);
  const menu = createMenuSheet(store, updates);
  views.value = {
    HistoryView: createHistoryView(store, form.openEdit),
    MenuSheet: menu.MenuSheet,
    AttemptSheet: () => <AttemptSheet form={form} store={store} />,
    openMenu: menu.open,
    openNewAttempt: form.openNew,
  };
}

let loaded: LoadResult | null = null;
try {
  loaded = loadData();
} catch (err) {
  // The storage can't be read at all. The app doesn't start, so it can't overwrite saved data
  // that is merely unreadable for now; after allowing storage, a reload starts it.
  alertStorageProblem("Can't read the saved data, so the app can't start", err);
}
if (loaded?.ok) {
  startApp(loaded);
} else if (loaded) {
  showProblemScreen({
    problems: loaded.problems,
    raw: loaded.raw,
    newer: loaded.newer,
    updates,
    onStartFresh: () => {
      clearData(); // if this throws, the problem screen stays (see ProblemScreen)
      startApp({ attempts: [], outcomes: [] });
    },
  });
}

render(<App views={views} />, document.getElementById('app')!);
