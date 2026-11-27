import type { FunctionComponent } from 'preact';
import type { Updates } from '../pwa';
import type { Store } from '../store';
import { Icon } from './Icon';
import { ProblemScreen } from './ProblemScreen';

/** The running app: its store and views (null when the storage can't be read at all). */
export interface Views {
  store: Store;
  HistoryView: FunctionComponent;
  MenuSheet: FunctionComponent;
  AttemptSheet: FunctionComponent;
  openMenu: () => void;
  openNewAttempt: () => void;
}

/**
 * The whole page: header, problem screen, history, the + button and the sheets. While the saved
 * data can't be used, only the problem screen.
 */
export function App({ views, updates }: { views: Views | null; updates: Updates }) {
  const app = views?.store.status.value.kind === 'ready' ? views : null;
  return (
    <div class="app-container">
      <header>
        <h1>Climbing Log</h1>
        <button
          id="openMenuBtn"
          class="menu-btn"
          aria-label="Data & Backup Menu"
          title="Data & Backup"
          onClick={() => app?.openMenu()}
        >
          <Icon name="menu" />
        </button>
      </header>

      <ProblemScreen store={views?.store ?? null} updates={updates} />

      <main id="mainContent">{app && <app.HistoryView />}</main>

      <button
        id="newAttemptBtn"
        class="fab"
        aria-label="New Attempt"
        onClick={() => app?.openNewAttempt()}
      >
        <Icon name="plus" />
      </button>

      {app && <app.MenuSheet />}
      {app && <app.AttemptSheet />}
    </div>
  );
}
