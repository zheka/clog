import { effect, signal, type Signal } from '@preact/signals';
import type { FunctionComponent } from 'preact';
import { formatDay, getActiveSession } from '../core/sessions';
import type { Updates } from '../pwa';
import type { Store } from '../store';
import { reported } from './dom';
import { HomeScreen } from './HomeScreen';
import { Icon } from './Icon';
import { ProblemScreen } from './ProblemScreen';
import { SessionScreen } from './SessionScreen';

export type Route =
  | { screen: 'home' }
  | { screen: 'session'; sessionId: string | null; startExpanded: boolean; draftStartedAt: string };

/** The running app: its store, navigation, and views (null when storage can't be read at all). */
export interface Views {
  store: Store;
  route: Signal<Route>;
  locationEmpty: Signal<boolean>;
  MenuSheet: FunctionComponent;
  AttemptSheet: FunctionComponent;
  openMenu: () => void;
  openNewSession: () => void;
  openSession: (sessionId: string) => void;
  goHome: () => void;
  openNewAttempt: () => void;
  openEditAttempt: (sessionId: string, attemptId: string) => void;
}

export function createInitialRoute(store: Store): Route {
  if (store.status.peek().kind !== 'ready') return { screen: 'home' };
  const active = getActiveSession(store.state.peek().sessions);
  if (active) {
    return {
      screen: 'session',
      sessionId: active.id,
      startExpanded: false,
      draftStartedAt: active.startedAt,
    };
  }
  return { screen: 'home' };
}

/** Keeps route valid when sessions disappear (e.g. deleted in another window or after Start fresh). */
export function createNavigation(store: Store) {
  const route = signal<Route>(createInitialRoute(store));
  const locationEmpty = signal(false);

  effect(() => {
    if (store.status.value.kind !== 'ready') {
      route.value = { screen: 'home' };
      return;
    }
    const sessions = store.state.value.sessions;
    const current = route.peek();
    if (current.screen === 'session' && current.sessionId !== null) {
      const exists = sessions.some((s) => s.id === current.sessionId);
      if (!exists) route.value = { screen: 'home' };
    }
  });

  function goHome() {
    route.value = { screen: 'home' };
    locationEmpty.value = false;
  }

  function openSession(sessionId: string) {
    const sess = store.state.peek().sessions.find((s) => s.id === sessionId);
    if (!sess) return;
    route.value = {
      screen: 'session',
      sessionId: sess.id,
      startExpanded: false,
      draftStartedAt: sess.startedAt,
    };
  }

  function openNewSession() {
    if (!reported(store.refresh(), "Couldn't create the session")) return;
    const sessions = store.state.peek().sessions;
    const latest = sessions.length > 0 ? sessions[sessions.length - 1] : null;
    const nowIso = new Date().toISOString();
    if (latest?.location) {
      const res = store.addSession({ location: latest.location, startedAt: nowIso });
      if (!reported(res, "Couldn't create the session") || !res.ok) return;
      route.value = {
        screen: 'session',
        sessionId: res.id,
        startExpanded: true,
        draftStartedAt: nowIso,
      };
    } else {
      route.value = {
        screen: 'session',
        sessionId: null,
        startExpanded: true,
        draftStartedAt: nowIso,
      };
    }
  }

  return { route, locationEmpty, goHome, openSession, openNewSession };
}

/**
 * The whole page: header, problem screen, Home or Session screen, the + button, and the sheets.
 * While the saved data can't be used, only the problem screen.
 */
export function App({ views, updates }: { views: Views | null; updates: Updates }) {
  const app = views?.store.status.value.kind === 'ready' ? views : null;
  const route: Route = app ? app.route.value : { screen: 'home' };
  const sessions = app ? app.store.state.value.sessions : [];

  const activeSession =
    route.screen === 'session' && route.sessionId !== null
      ? sessions.find((s) => s.id === route.sessionId)
      : undefined;

  const sessionTitle =
    route.screen === 'session'
      ? `${activeSession?.location || 'New session'} · ${formatDay(activeSession?.startedAt ?? route.draftStartedAt)}`
      : '';

  const attemptDisabled =
    !app || route.screen !== 'session' || route.sessionId === null || app.locationEmpty.value;

  return (
    <div class="app-container">
      <header>
        {route.screen === 'session' && app ? (
          <div class="header-session">
            <button
              id="backToHomeBtn"
              class="back-btn"
              aria-label="Back to Home"
              onClick={app.goHome}
            >
              <Icon name="back" />
            </button>
            <h1 id="sessionHeaderTitle">{sessionTitle}</h1>
          </div>
        ) : (
          <>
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
          </>
        )}
      </header>

      <ProblemScreen store={views?.store ?? null} updates={updates} />

      <main id="mainContent">
        {app &&
          (route.screen === 'home' ? (
            <HomeScreen sessions={sessions} onOpenSession={app.openSession} />
          ) : (
            <SessionScreen
              store={app.store}
              sessionId={route.sessionId}
              draftStartedAt={route.draftStartedAt}
              startExpanded={route.startExpanded}
              onDraftCreated={(id) => {
                app.route.value = {
                  screen: 'session',
                  sessionId: id,
                  startExpanded: true,
                  draftStartedAt: route.draftStartedAt,
                };
              }}
              onLocationEmptyChange={(empty) => {
                app.locationEmpty.value = empty;
              }}
              onEditAttempt={app.openEditAttempt}
              onDeleted={app.goHome}
            />
          ))}
      </main>

      {route.screen === 'session' && app ? (
        <button
          id="newAttemptBtn"
          class={attemptDisabled ? 'fab disabled' : 'fab'}
          aria-label="New attempt"
          disabled={attemptDisabled}
          onClick={() => {
            if (!attemptDisabled) app.openNewAttempt();
          }}
        >
          <Icon name="plus" />
        </button>
      ) : (
        <button
          id="newSessionBtn"
          class="fab"
          aria-label="New session"
          onClick={() => app?.openNewSession()}
        >
          <Icon name="plus" />
        </button>
      )}

      {app && <app.MenuSheet />}
      {app && <app.AttemptSheet />}
    </div>
  );
}
