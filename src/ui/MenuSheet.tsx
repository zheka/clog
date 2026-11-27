import { signal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { backupFileName, createBackup, parseBackup } from '../data/backup';
import { savedSize, SIZE_WARNING_CHARS } from '../data/storage';
import type { UpdateStatus, Updates } from '../pwa';
import type { Store } from '../store';
import { alertStorageProblem, downloadFile } from './dom';
import { Icon } from './Icon';

const UPDATE_TEXT: Record<UpdateStatus, string> = {
  unavailable: 'updates work in the installed app',
  'up-to-date': 'up to date · tap to check',
  checking: 'checking for updates…',
  ready: 'update ready · tap to install',
  offline: "couldn't check (offline?) · tap to retry",
};

/**
 * The "Data & Backup" sheet: JSON export and import, the app version with updates, and the size
 * of the saved data.
 */
export function createMenuSheet(store: Store, updates: Updates) {
  const open = signal(false);
  const updateStatus = signal(updates.status());
  updates.subscribe((status) => (updateStatus.value = status));

  function MenuSheet() {
    const fileInput = useRef<HTMLInputElement>(null);
    const close = () => (open.value = false);

    /** Takes in what other windows saved; false (after a popup) if that can't be done. */
    function refreshed(what: string): boolean {
      try {
        store.refresh();
        return true;
      } catch (err) {
        alertStorageProblem(what, err);
        return false;
      }
    }

    function exportBackup() {
      // Export what is saved now, including what another window saved since.
      if (!refreshed("Couldn't export")) return;
      const { attempts, outcomes } = store.state.peek();
      if (attempts.length === 0) {
        alert('No attempts to export.');
        return;
      }
      const json = JSON.stringify(createBackup(attempts, outcomes), null, 2);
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
      if (!refreshed("Couldn't import the backup")) return;
      const existing = store.state.peek().attempts.length;
      if (
        existing > 0 &&
        !confirm(
          `Importing this backup will completely REPLACE your existing ${existing} local attempts with the ${backup.attempts.length} attempts from the file.\n\nProceed?`,
        )
      ) {
        return;
      }
      try {
        store.replaceAll(backup);
      } catch (err) {
        alertStorageProblem("Couldn't import the backup", err);
        return;
      }
      close();
      alert(`Successfully imported ${backup.attempts.length} attempts.`);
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
              sub="Download versioned file with all attempts"
              icon="↑"
              onClick={exportBackup}
            />
            <MenuAction
              id="importJsonBtn"
              title="Import Backup (JSON)"
              sub="Restore attempts from a backup file"
              icon="↓"
              onClick={() => fileInput.current?.click()}
            />
            <MenuAction
              id="appUpdateBtn"
              title="App Version"
              sub={`${__APP_VERSION__} · ${UPDATE_TEXT[updateStatus.value]}`}
              subId="appUpdateStatus"
              icon="↻"
              onClick={() => (updates.status() === 'ready' ? updates.apply() : updates.check())}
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

  return { open: () => (open.value = true), MenuSheet };
}

/** Read when the menu opens. Past the warning size it turns red and says so. */
function SavedSize() {
  const size = savedSize();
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
