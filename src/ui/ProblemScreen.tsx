import { signal } from '@preact/signals';
import { useLayoutEffect } from 'preact/hooks';
import type { UpdateStatus, Updates } from '../pwa';
import { alertStorageProblem, downloadFile } from './dom';
import { TwoTapButton } from './TwoTapButton';

interface Problem {
  problems: string[];
  /** The saved text, unchanged. */
  raw: string;
  /** A newer version of the app saved the data: it is fine, this app needs updating. */
  newer: boolean;
  onStartFresh: () => void;
  updates: Updates;
}

const current = signal<Problem | null>(null);
const updateStatus = signal<UpdateStatus>('unavailable');
/** The Update button was tapped: from then on, its hint says how it went. */
const updateTapped = signal(false);

export function showProblemScreen(problem: Problem) {
  updateStatus.value = problem.updates.status();
  problem.updates.subscribe((status) => (updateStatus.value = status));
  current.value = problem;
}

/** Under the Update button: what the last tap did, when it didn't update. */
const UPDATE_HINT: Partial<Record<UpdateStatus, string>> = {
  checking: 'Checking for an update…',
  'up-to-date': 'No update found yet. Try again in a minute.',
  offline: "Couldn't check for an update (offline?). Tap to retry.",
};

/**
 * Hidden until `showProblemScreen`. Shown instead of the app when the saved data can't be used.
 * Saved by a newer version of the app: update the app (the data is fine and is never deleted
 * here). Otherwise: download the data, or start fresh.
 */
export function ProblemScreen() {
  const problem = current.value;
  // Hides the rest of the app (see .problem-mode in style.css), before the page is shown.
  useLayoutEffect(() => {
    document.body.classList.toggle('problem-mode', problem !== null);
  }, [problem]);
  const newer = problem?.newer ?? false;
  const hint = updateTapped.value ? UPDATE_HINT[updateStatus.value] : undefined;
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
              void problem?.updates.update();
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
            if (!problem) return;
            try {
              problem.onStartFresh();
              current.value = null;
            } catch (err) {
              alertStorageProblem("Couldn't delete the saved data", err);
            }
          }}
        />
      )}
    </section>
  );
}
