import { effect, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import type { FunctionComponent } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { AFTER_LABELS, BEFORE_LABELS, formatDay, getActiveSession } from '../core/sessions';
import { cleanText } from '../core/text';
import type { Updates } from '../pwa';
import type { Store } from '../store';
import { Chevron } from './Chevron';
import { reported } from './dom';
import { HomeScreen } from './HomeScreen';
import { Icon } from './Icon';
import { ProblemScreen } from './ProblemScreen';
import { SessionScreen } from './SessionScreen';

export type Route =
  | { screen: 'home' }
  | { screen: 'session'; sessionId: string | null; startExpanded: boolean; draftStartedAt: string };

type HistoryState =
  | { clogScreen: 'home' }
  | {
      clogScreen: 'session';
      sessionId: string | null;
      draftStartedAt: string;
      hasHomeBack: boolean;
      clogSheet?: 'attempt';
    };

export interface AttemptSheetHandle {
  isOpen: ReadonlySignal<boolean>;
  close: () => void;
}

function isHistoryState(state: unknown): state is HistoryState {
  if (!state || typeof state !== 'object') return false;
  const screen = (state as { clogScreen?: unknown }).clogScreen;
  return screen === 'home' || screen === 'session';
}

/** The running app: its store, navigation, and views (null when storage can't be read at all). */
export interface Views {
  store: Store;
  route: ReadonlySignal<Route>;
  locationEmpty: Signal<boolean>;
  detailsExpanded: ReadonlySignal<boolean>;
  toggleDetails: () => void;
  setLocationEmpty: (empty: boolean) => void;
  setDraftStartedAt: (iso: string) => void;
  MenuSheet: FunctionComponent;
  AttemptSheet: FunctionComponent;
  openMenu: () => void;
  openNewSession: () => void;
  openSession: (sessionId: string) => void;
  promoteDraft: (sessionId: string) => void;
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

/**
 * Keeps route valid when sessions disappear (e.g. deleted in another window or after Start fresh)
 * and syncs Home <-> Session transitions with browser history so swipe-back returns Home instead
 * of closing the app.
 */
export function createNavigation(store: Store, attemptSheet?: AttemptSheetHandle) {
  const initial = createInitialRoute(store);
  const route = signal<Route>(initial);
  const locationEmpty = signal(false);

  function sessionHasLocation(sessionId: string | null): boolean {
    if (sessionId === null || store.status.peek().kind !== 'ready') return false;
    const sess = store.state.peek().sessions.find((s) => s.id === sessionId);
    return Boolean(cleanText(sess?.location ?? ''));
  }

  const detailsExpanded = signal(
    initial.screen === 'session' &&
      (initial.startExpanded || !sessionHasLocation(initial.sessionId)),
  );

  // Whether the previous browser history entry is this app's Home screen (false on a fresh smart
  // launch into an active session, so tapping ← won't call history.back() and exit the app).
  const initialState = isHistoryState(window.history.state) ? window.history.state : null;
  let hasHomeBack =
    initial.screen === 'session' &&
    initialState?.clogScreen === 'session' &&
    initialState.hasHomeBack;
  // Whether an AttemptSheet history entry is currently pushed on top of the Session entry.
  let hasSheetBack = false;
  // Number of programmatic `history.back()` / `history.go()` calls currently in flight.
  let pendingBacks = 0;

  function toHistoryState(r: Route, homeBack: boolean, sheet?: 'attempt'): HistoryState {
    if (r.screen === 'home') return { clogScreen: 'home' };
    const state: Extract<HistoryState, { clogScreen: 'session' }> = {
      clogScreen: 'session',
      sessionId: r.sessionId,
      draftStartedAt: r.draftStartedAt,
      hasHomeBack: homeBack,
    };
    if (sheet) state.clogSheet = sheet;
    return state;
  }

  function replaceHistory(r: Route, homeBack: boolean) {
    window.history.replaceState(toHistoryState(r, homeBack), '');
  }

  function pushSessionHistory(r: Extract<Route, { screen: 'session' }>) {
    window.history.pushState(toHistoryState(r, true), '');
    hasHomeBack = true;
  }

  function pushSheetHistory(r: Extract<Route, { screen: 'session' }>) {
    window.history.pushState(toHistoryState(r, hasHomeBack, 'attempt'), '');
    hasSheetBack = true;
  }

  replaceHistory(initial, hasHomeBack);

  function goHome() {
    route.value = { screen: 'home' };
    locationEmpty.value = false;
    detailsExpanded.value = false;
    let steps = 0;
    if (hasSheetBack) {
      hasSheetBack = false;
      steps++;
    }
    if (hasHomeBack) {
      hasHomeBack = false;
      steps++;
    }
    if (attemptSheet?.isOpen.peek()) {
      attemptSheet.close();
    }
    if (steps > 0) {
      pendingBacks++;
      if (steps === 1) window.history.back();
      else window.history.go(-steps);
    } else if (pendingBacks === 0) {
      replaceHistory({ screen: 'home' }, false);
    }
  }

  function enterSession(next: Extract<Route, { screen: 'session' }>) {
    const wasSession = route.peek().screen === 'session';
    route.value = next;
    detailsExpanded.value = next.startExpanded || !sessionHasLocation(next.sessionId);
    if (pendingBacks > 0) return; // popstate from in-flight back() will push this route
    if (wasSession) {
      replaceHistory(next, hasHomeBack);
    } else {
      pushSessionHistory(next);
    }
  }

  function toggleDetails() {
    detailsExpanded.value = !detailsExpanded.value || locationEmpty.value;
  }

  function collapseDetails() {
    if (!locationEmpty.value) detailsExpanded.value = false;
  }

  function setLocationEmpty(empty: boolean) {
    locationEmpty.value = empty;
    if (empty) detailsExpanded.value = true;
  }

  function setDraftStartedAt(iso: string) {
    const current = route.peek();
    if (current.screen !== 'session' || current.sessionId !== null) return;
    const next: Extract<Route, { screen: 'session' }> = { ...current, draftStartedAt: iso };
    route.value = next;
    if (pendingBacks === 0 && !hasSheetBack) replaceHistory(next, hasHomeBack);
  }

  function promoteDraft(sessionId: string) {
    const current = route.peek();
    if (current.screen !== 'session' || current.sessionId !== null) return;
    const next: Extract<Route, { screen: 'session' }> = {
      screen: 'session',
      sessionId,
      startExpanded: true,
      draftStartedAt: current.draftStartedAt,
    };
    route.value = next;
    if (pendingBacks === 0 && !hasSheetBack) replaceHistory(next, hasHomeBack);
  }

  function openSession(sessionId: string) {
    const sess = store.state.peek().sessions.find((s) => s.id === sessionId);
    if (!sess) return;
    enterSession({
      screen: 'session',
      sessionId: sess.id,
      startExpanded: false,
      draftStartedAt: sess.startedAt,
    });
  }

  function openNewSession() {
    if (!reported(store.refresh(), "Couldn't create the session")) return;
    const sessions = store.state.peek().sessions;
    const latest = sessions.length > 0 ? sessions[sessions.length - 1] : null;
    const nowIso = new Date().toISOString();
    if (latest?.location) {
      const res = store.addSession({ location: latest.location, startedAt: nowIso });
      if (!reported(res, "Couldn't create the session") || !res.ok) return;
      enterSession({
        screen: 'session',
        sessionId: res.id,
        startExpanded: true,
        draftStartedAt: nowIso,
      });
    } else {
      enterSession({
        screen: 'session',
        sessionId: null,
        startExpanded: true,
        draftStartedAt: nowIso,
      });
    }
  }

  function onPopState(event: PopStateEvent) {
    const state = isHistoryState(event.state) ? event.state : null;

    if (pendingBacks > 0) {
      pendingBacks--;
      if (pendingBacks > 0) return;
      const current = route.peek();
      if (current.screen === 'session') {
        if (state?.clogScreen !== 'session') pushSessionHistory(current);
        if (attemptSheet?.isOpen.peek() && !hasSheetBack) pushSheetHistory(current);
      } else if (state?.clogScreen === 'session' && state.hasHomeBack) {
        pendingBacks++;
        window.history.back();
      } else {
        replaceHistory({ screen: 'home' }, false);
      }
      return;
    }

    // Swipe-back from an open AttemptSheet closes the sheet and keeps the Session screen open.
    if (hasSheetBack && !(state?.clogScreen === 'session' && state.clogSheet === 'attempt')) {
      hasSheetBack = false;
      attemptSheet?.close();
      if (state?.clogScreen === 'session' && route.peek().screen === 'session') {
        hasHomeBack = state.hasHomeBack;
        return;
      }
    }

    if (state?.clogScreen === 'session' && store.status.peek().kind === 'ready') {
      const sess =
        state.sessionId !== null
          ? store.state.peek().sessions.find((s) => s.id === state.sessionId)
          : undefined;
      if (sess) {
        const nextRoute: Extract<Route, { screen: 'session' }> = {
          screen: 'session',
          sessionId: sess.id,
          startExpanded: false,
          draftStartedAt: sess.startedAt,
        };
        route.value = nextRoute;
        detailsExpanded.value = !cleanText(sess.location);
        hasHomeBack = state.hasHomeBack;
        if (state.clogSheet === 'attempt') {
          replaceHistory(nextRoute, state.hasHomeBack);
        }
        return;
      }
      // Forward navigation landed on a deleted or unsaved-draft session: bounce back to Home.
      if (state.hasHomeBack) {
        route.value = { screen: 'home' };
        locationEmpty.value = false;
        detailsExpanded.value = false;
        hasHomeBack = false;
        pendingBacks++;
        window.history.back();
        return;
      }
    }

    route.value = { screen: 'home' };
    locationEmpty.value = false;
    detailsExpanded.value = false;
    hasHomeBack = false;
    hasSheetBack = false;
    attemptSheet?.close();
  }

  const stopSync = effect(() => {
    if (store.status.value.kind !== 'ready') {
      goHome();
      return;
    }
    const sessions = store.state.value.sessions;
    const current = route.peek();
    if (current.screen === 'session' && current.sessionId !== null) {
      const exists = sessions.some((s) => s.id === current.sessionId);
      if (!exists) goHome();
    }
  });

  const stopSheetSync = attemptSheet
    ? effect(() => {
        const open = attemptSheet.isOpen.value;
        const current = route.peek();
        if (open) {
          if (current.screen === 'session' && !hasSheetBack && pendingBacks === 0) {
            pushSheetHistory(current);
          }
        } else if (hasSheetBack) {
          hasSheetBack = false;
          pendingBacks++;
          window.history.back();
        }
      })
    : undefined;

  window.addEventListener('popstate', onPopState);

  function dispose() {
    stopSync();
    stopSheetSync?.();
    window.removeEventListener('popstate', onPopState);
  }

  return {
    route,
    locationEmpty,
    detailsExpanded,
    toggleDetails,
    collapseDetails,
    setLocationEmpty,
    setDraftStartedAt,
    goHome,
    openSession,
    openNewSession,
    promoteDraft,
    dispose,
  };
}

/**
 * The whole page: header, problem screen, Home or Session screen, the + button, and the sheets.
 * While the saved data can't be used, only the problem screen.
 */
export function App({ views, updates }: { views: Views | null; updates: Updates }) {
  const app = views?.store.status.value.kind === 'ready' ? views : null;
  const route: Route = app ? app.route.value : { screen: 'home' };
  const sessions = app ? app.store.state.value.sessions : [];

  // Reset scroll to the top whenever opening a session (or expanding its details), and restore
  // Home's scroll position when returning to Home.
  const homeScrollRef = useRef(0);
  const prevScreenRef = useRef<Route['screen']>(route.screen);
  const routeKey =
    route.screen === 'session' ? `session:${route.sessionId ?? route.draftStartedAt}` : 'home';
  const detailsExpanded = app ? app.detailsExpanded.value : false;

  if (prevScreenRef.current === 'home' && route.screen === 'session') {
    homeScrollRef.current = window.scrollY;
  }
  prevScreenRef.current = route.screen;

  useLayoutEffect(() => {
    if (route.screen === 'session') {
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(0, homeScrollRef.current);
    }
  }, [routeKey]);

  useLayoutEffect(() => {
    if (route.screen === 'session' && detailsExpanded) {
      window.scrollTo(0, 0);
    }
  }, [detailsExpanded]);

  const activeSession =
    route.screen === 'session' && route.sessionId !== null
      ? sessions.find((s) => s.id === route.sessionId)
      : undefined;

  const sessionTitle =
    route.screen === 'session'
      ? `${formatDay(activeSession?.startedAt ?? route.draftStartedAt)} · ${activeSession?.location || 'New session'}`
      : '';

  const before = activeSession?.before;
  const after = activeSession?.after;
  const ratingSummary =
    before !== undefined && after !== undefined
      ? `${BEFORE_LABELS[before]} → ${AFTER_LABELS[after]}`
      : before !== undefined
        ? BEFORE_LABELS[before]
        : after !== undefined
          ? `→ ${AFTER_LABELS[after]}`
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
            <button
              type="button"
              id="sessionDetailsHeader"
              class={
                app.detailsExpanded.value
                  ? 'header-session-toggle'
                  : 'header-session-toggle collapsed'
              }
              aria-expanded={app.detailsExpanded.value}
              onClick={app.toggleDetails}
            >
              <span class="header-session-text">
                <span id="sessionHeaderTitle" class="header-session-title">
                  {sessionTitle}
                </span>
                {ratingSummary && (
                  <span id="sessionDetailsSummary" class="header-session-ratings">
                    {ratingSummary}
                  </span>
                )}
              </span>
              <Chevron />
            </button>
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
              expanded={app.detailsExpanded.value}
              onDraftCreated={app.promoteDraft}
              onDraftStartedAtChange={app.setDraftStartedAt}
              onLocationEmptyChange={app.setLocationEmpty}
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
