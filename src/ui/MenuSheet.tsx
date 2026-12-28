import { effect, signal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import type { Session } from '../core/types';
import { backupFileName, createBackup, parseBackup } from '../data/backup';
import { savedSize, SIZE_WARNING_CHARS } from '../data/storage';
import type { UpdateStatus, Updates } from '../pwa';
import type { Store } from '../store';
import { downloadFile, reported } from './dom';
import { Icon } from './Icon';

const UPDATE_TEXT: Record<UpdateStatus, string> = {
  unavailable: 'updates work in the installed app',
  'up-to-date': 'up to date · tap to check',
  checking: 'checking for updates…',
  ready: 'update ready · tap to install',
  offline: "couldn't check (offline?) · tap to retry",
};

const countAttempts = (sessions: readonly Session[]) =>
  sessions.reduce((sum, s) => sum + s.attempts.length, 0);

const plural = (n: number, word: string) => (n === 1 ? word : `${word}s`);

/**
 * The "Data & Backup" sheet: JSON export and import, the app version with updates, and the size
 * of the saved data.
 */
export function createMenuSheet(store: Store, updates: Updates, onImported?: () => void) {
  const open = signal(false);
  // The problem screen replaces the app: the menu must not come back after starting fresh.
  const stop = effect(() => {
    if (store.status.value.kind !== 'ready') open.value = false;
  });

  function MenuSheet() {
    const fileInput = useRef<HTMLInputElement>(null);
    const close = () => (open.value = false);

    function exportBackup() {
      // Export what is saved now, including what another window saved since.
      if (!reported(store.refresh(), "Couldn't export")) return;
      const { sessions } = store.state.peek();
      if (sessions.length === 0) {
        alert('No sessions to export.');
        return;
      }
      const json = JSON.stringify(createBackup(sessions), null, 2);
      downloadFile(backupFileName(), json, 'application/json;charset=utf-8;');
      close();
    }

    function importBackup(text: string) {
      let backup;
      try {
        backup = parseBackup(text);
      } catch (err) {
        alert('Failed to import JSON file: ' + (err as Error).message);
        return;
      }
      // Count (and later replace) what is saved now, including what another window saved since.
      if (!reported(store.refresh(), "Couldn't import the backup")) return;
      const existing = store.state.peek().sessions;
      const existingAttempts = countAttempts(existing);
      const nextSessions = backup.sessions.length;
      const nextAttempts = countAttempts(backup.sessions);
      if (
        existing.length > 0 &&
        !confirm(
          `Importing this backup will completely REPLACE your existing ${existing.length} local ${plural(existing.length, 'session')} (${existingAttempts} ${plural(existingAttempts, 'attempt')}) with the ${nextSessions} ${plural(nextSessions, 'session')} (${nextAttempts} ${plural(nextAttempts, 'attempt')}) from the file.\n\nProceed?`,
        )
      ) {
        return;
      }
      if (!reported(store.replaceAll(backup), "Couldn't import the backup")) return;
      close();
      onImported?.();
      alert(
        `Successfully imported ${nextSessions} ${plural(nextSessions, 'session')} (${nextAttempts} ${plural(nextAttempts, 'attempt')}).`,
      );
    }

    async function onFileChosen() {
      const input = fileInput.current!;
      const file = input.files?.[0];
      if (!file) return;
      try {
        importBackup(await file.text());
      } catch (err) {
        // reading the file failed (importBackup reports its own problems)
        alert('Failed to import JSON file: ' + (err as Error).message);
      } finally {
        input.value = ''; // allow choosing the same file again
      }
    }

    return (
      <div
        id="menuSheet"
        class={open.value ? 'modal-overlay active' : 'modal-overlay'}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div class="modal-sheet">
          <div class="modal-header">
            <span class="modal-title">Data & Backup</span>
            <button id="closeMenuSheetBtn" class="close-btn" onClick={close} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <div class="menu-actions">
            <MenuAction
              id="exportJsonBtn"
              title="Export Backup (JSON)"
              sub="Download versioned file with all sessions"
              icon="↑"
              onClick={exportBackup}
            />
            <MenuAction
              id="importJsonBtn"
              title="Import Backup (JSON)"
              sub="Restore sessions from a backup file"
              icon="↓"
              onClick={() => fileInput.current?.click()}
            />
            <MenuAction
              id="appUpdateBtn"
              title="App Version"
              sub={`${__APP_VERSION__} · ${UPDATE_TEXT[updates.status.value]}`}
              subId="appUpdateStatus"
              icon="↻"
              onClick={() => (updates.status.value === 'ready' ? updates.apply() : updates.check())}
            />
          </div>
          {open.value && <SavedSize />}
          <input
            type="file"
            id="importFileInput"
            ref={fileInput}
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={onFileChosen}
          />
        </div>
      </div>
    );
  }

  return {
    open: () => (open.value = true),
    close: () => (open.value = false),
    dispose: stop,
    MenuSheet,
  };
}

/** Read when the menu opens. Past the warning size it turns red and says so. */
function SavedSize() {
  const size = savedSize();
  if (size === null) return null;
  const over = size > SIZE_WARNING_CHARS;
  return (
    <p id="savedSize" class={over ? 'menu-saved-size over' : 'menu-saved-size'}>
      Saved data: {(size / 1_000_000).toFixed(2)} MB
      {over && ` · over ${SIZE_WARNING_CHARS / 1_000_000} MB`}
    </p>
  );
}

interface ActionProps {
  id: string;
  title: string;
  sub: string;
  subId?: string;
  icon: string;
  onClick: () => void;
}

function MenuAction({ id, title, sub, subId, icon, onClick }: ActionProps) {
  return (
    <button type="button" id={id} class="menu-action-btn" onClick={onClick}>
      <div class="menu-action-info">
        <span>{title}</span>
        <span class="menu-action-sub" id={subId}>
          {sub}
        </span>
      </div>
      <span class="menu-action-icon">{icon}</span>
    </button>
  );
}
