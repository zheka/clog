// @vitest-environment jsdom
/** UI tests: The backup menu: export, import, app version, saved size. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  $,
  alertMock,
  attempt,
  confirmMock,
  NOW,
  session,
  start,
  STORAGE_KEY,
  storedData,
  storedSessions,
  useAppTestSetup,
} from './test-app';

const NEWER = JSON.stringify({ version: 'clog 9.0.0', sessions: [] });

function expectNewerProblemScreen() {
  expect(alertMock).not.toHaveBeenCalled();
  expect($('problemScreen').hidden).toBe(false);
  expect($('updateAppBtn')).not.toBeNull();
  expect($('menuSheet')).toBeNull();
  expect(localStorage.getItem(STORAGE_KEY)).toBe(NEWER);
}

useAppTestSetup();

describe('backup menu', () => {
  it('shows the app version and saved size (red past 1 MB)', async () => {
    await start([session()]);
    expect($('appUpdateStatus').textContent).toMatch(
      /^\S+ · \d{4}-\d\d-\d\d · updates work in the installed app$/,
    );
    $('openMenuBtn').click();
    expect($('savedSize').textContent).toBe('Saved data: 0.00 MB');
    expect($('savedSize').classList.contains('over')).toBe(false);

    await start([session({ location: 'x'.repeat(1_100_000) })]);
    $('openMenuBtn').click();
    expect($('savedSize').textContent).toBe('Saved data: 1.10 MB · over 1 MB');
    expect($('savedSize').classList.contains('over')).toBe(true);
  });

  it('does not crash when opening the menu if storage becomes unreadable', async () => {
    await start([session()]);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access is denied.', 'SecurityError');
    });
    $('openMenuBtn').click();
    expect($('menuSheet').classList.contains('active')).toBe(true);
    expect($('savedSize')).toBeNull();
  });

  it('opens and closes', async () => {
    await start([session()]);
    $('openMenuBtn').click();
    expect($('menuSheet').classList.contains('active')).toBe(true);
    $('closeMenuSheetBtn').click();
    expect($('menuSheet').classList.contains('active')).toBe(false);
    $('openMenuBtn').click();
    $('menuSheet').click();
    expect($('menuSheet').classList.contains('active')).toBe(false);
  });

  describe('export', () => {
    let blob: Blob | undefined;
    let downloadName: string | undefined;

    beforeEach(() => {
      blob = undefined;
      downloadName = undefined;
      URL.createObjectURL = vi.fn((b: Blob) => {
        blob = b;
        return 'blob:test';
      });
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloadName = this.getAttribute('download') ?? undefined;
      });
    });

    it('alerts when there is nothing to export', async () => {
      await start(undefined);
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(alertMock).toHaveBeenCalledWith('No sessions to export.');
      expect(blob).toBeUndefined();
      expect($('menuSheet').classList.contains('active')).toBe(true);
    });

    it('downloads a clog 0.2.0 backup and closes the menu', async () => {
      const s = session({
        attempts: [attempt({ activity: 'kilter', angle: '40', tags: ['crimp'] })],
      });
      await start([s]);
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(downloadName).toBe('clog_backup_2026-12-27.json');
      expect(blob!.type).toBe('application/json;charset=utf-8;');
      expect(JSON.parse(await blob!.text())).toEqual({
        version: 'clog 0.2.0',
        exportedAt: NOW.toISOString(),
        sessions: [s],
      });
      expect($('menuSheet').classList.contains('active')).toBe(false);
    });

    it('exports what another window saved meanwhile', async () => {
      await start(undefined);
      const s = session();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 'clog 0.2.0', sessions: [s] }));
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(alertMock).not.toHaveBeenCalled();
      expect(JSON.parse(await blob!.text()).sessions).toEqual([s]);
    });

    it("exports nothing when another window saved data this one can't read", async () => {
      await start([session()]);
      localStorage.setItem(STORAGE_KEY, NEWER);
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expectNewerProblemScreen();
      expect(blob).toBeUndefined();
    });
  });

  describe('import', () => {
    function importFile(content: string) {
      const input = $<HTMLInputElement>('importFileInput');
      Object.defineProperty(input, 'files', {
        value: [new File([content], 'backup.json')],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
    }

    const backup = {
      version: 'clog 0.2.0',
      exportedAt: '2026-12-27T09:00:00.000Z',
      sessions: [
        session({
          id: 's-b',
          startedAt: '2026-12-22T10:00:00Z',
          attempts: [attempt({ id: 'b2', loggedAt: '2026-12-22T10:30:00Z', outcome: 'send' })],
        }),
        session({
          id: 's-a',
          startedAt: '2026-12-20T10:00:00Z',
          attempts: [attempt({ id: 'b1', loggedAt: '2026-12-20T10:10:00Z', outcome: 'flash' })],
        }),
      ],
    };

    it('replaces existing data after confirmation and sorts sessions oldest first', async () => {
      await start([session()]);
      $('openMenuBtn').click();
      importFile(JSON.stringify(backup));
      await vi.waitFor(() =>
        expect(alertMock).toHaveBeenCalledWith('Successfully imported 2 sessions (2 attempts).'),
      );
      expect(confirmMock).toHaveBeenCalledWith(
        'Importing this backup will completely REPLACE your existing 1 local session (1 attempt) with the 2 sessions (2 attempts) from the file.\n\nProceed?',
      );
      expect(storedData().version).toBe('clog 0.2.0');
      expect(storedSessions().map((s) => s.id)).toEqual(['s-a', 's-b']);
      expect(document.querySelectorAll('.session-row')).toHaveLength(2);
      expect($('menuSheet').classList.contains('active')).toBe(false);
    });

    it('keeps data when the user cancels and skips confirm on empty local data', async () => {
      confirmMock.mockReturnValue(false);
      await start([session()]);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(confirmMock).toHaveBeenCalled());
      expect(storedSessions().map((s) => s.id)).toEqual(['s1']);

      confirmMock.mockClear();
      confirmMock.mockReturnValue(true);
      await start(undefined);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(confirmMock).not.toHaveBeenCalled();
      expect(storedSessions()).toHaveLength(2);
    });

    it('refuses files with problems and older 0.1.0 backups', async () => {
      await start([session()]);
      const broken = {
        ...backup,
        sessions: [
          session({
            attempts: [attempt({ id: 'x', outcome: 'flashh', activity: 'ice' })],
          }),
        ],
      };
      importFile(JSON.stringify(broken));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock.mock.calls[0][0]).toContain(
        'session #1, attempt #1 (id x…): unknown activity "ice"',
      );
      expect(storedSessions().map((s) => s.id)).toEqual(['s1']);

      alertMock.mockClear();
      importFile(JSON.stringify({ version: 'clog 0.1.0', outcomes: [], attempts: [] }));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock.mock.calls[0][0]).toMatch(/older than this app/);
    });

    it('imports a valid empty backup (sessions: [])', async () => {
      await start([session()]);
      importFile(JSON.stringify({ ...backup, sessions: [] }));
      await vi.waitFor(() =>
        expect(alertMock).toHaveBeenCalledWith('Successfully imported 0 sessions (0 attempts).'),
      );
      expect(storedSessions()).toEqual([]);
    });

    it("replaces nothing when another window saved data this one can't read", async () => {
      await start([session()]);
      localStorage.setItem(STORAGE_KEY, NEWER);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect($('problemScreen').hidden).toBe(false));
      expectNewerProblemScreen();
    });
  });
});
