import { signal } from '@preact/signals';
import { useLayoutEffect } from 'preact/hooks';
import type { UpdateStatus, Updates } from '../pwa';
import type { Store } from '../store';
import { downloadFile, reported } from './dom';
import { TwoTapButton } from './TwoTapButton';

/** The Update button was tapped: from then on, its hint says how it went. */
const updateTapped = signal(false);

/** Under the Update button: what the last tap did, when it didn't update. */
const UPDATE_HINT: Partial<Record<UpdateStatus, string>> = {
  checking: 'Checking for an update…',
  offline: "Couldn't check for an update (offline?). Tap to retry.",
};

/**
 * Shown instead of the app while the saved data can't be used (at start, or when another window
 * saves data this one can't read). Saved by a newer version of the app: update the app (the data
 * is fine and is never deleted here). Otherwise: download the data, or start fresh.
 */
export function ProblemScreen({ store, updates }: { store: Store | null; updates: Updates }) {
  const status = store?.status.value;
  const problem = status?.kind === 'problem' ? status : null;
  // Hides the rest of the app (see .problem-mode in style.css), before the page is shown.
  useLayoutEffect(() => {
    document.body.classList.toggle('problem-mode', problem !== null);
  }, [problem]);
  const newer = problem?.newer ?? false;
  const hint = updateTapped.value ? UPDATE_HINT[updates.status.value] : undefined;
  return (
    <section id="problemScreen" class="problem-screen" hidden={!problem}>
      {newer ? (
        <>
          <h2>Saved by a newer version of the app</h2>
          <p>
            The saved data is fine, but this version of the app can't read it. Update the app to
            keep logging.
          </p>
        </>
      ) : (
        <>
          <h2>Saved data can't be used</h2>
          <p>
            The data saved in this browser doesn't match this version of the app. Download it to fix
            it at your desk, or start fresh to keep logging now (this deletes the saved data).
          </p>
        </>
      )}
      <pre id="problemList" class="problem-list">
        {problem?.problems.join('\n')}
      </pre>
      {newer && (
        <>
          <button
            type="button"
            id="updateAppBtn"
            class="problem-btn"
            onClick={() => {
              updateTapped.value = true;
              void updates.update();
            }}
          >
            Update app
          </button>
          {hint && (
            <p id="updateAppHint" class="problem-hint">
              {hint}
            </p>
          )}
        </>
      )}
      <button
        type="button"
        id="downloadSavedDataBtn"
        class={newer ? 'problem-btn secondary' : 'problem-btn'}
        onClick={() => {
          if (!problem) return;
          const date = new Date().toISOString().slice(0, 10);
          downloadFile(
            `clog_saved_data_${date}.json`,
            problem.raw,
            'application/json;charset=utf-8;',
          );
        }}
      >
        Download saved data
      </button>
      {!newer && (
        <TwoTapButton
          id="startFreshBtn"
          class="problem-btn danger"
          label="Start fresh"
          confirmLabel="Tap again to delete saved data"
          onConfirm={() => {
            if (store) reported(store.startFresh(), "Couldn't delete the saved data");
          }}
        />
      )}
    </section>
  );
}
