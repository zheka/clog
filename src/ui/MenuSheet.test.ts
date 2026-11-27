// @vitest-environment jsdom
/** UI tests: The backup menu: export, import, app version. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOW,
  q,
  $,
  storedData,
  stored,
  storedOutcomes,
  attempt,
  OUTCOMES,
  alertMock,
  confirmMock,
  start,
  useAppTestSetup,
  STORAGE_KEY,
} from './test-app';

const NEWER = JSON.stringify({ version: 'clog 9.0.0', outcomes: [], attempts: [] });
const NEWER_PROBLEM =
  "another window of the app saved data this one can't read. Reload the app.\n\n" +
  'version "clog 9.0.0" is newer than this app (clog 0.1.0); update the app';

useAppTestSetup();

describe('backup menu', () => {
  it('shows the app version (updates only in the installed app)', async () => {
    await start([attempt()]);
    expect($('appUpdateStatus').textContent).toMatch(
      /^\S+ · \d{4}-\d\d-\d\d · updates work in the installed app$/,
    );
    $('appUpdateBtn').click(); // nothing to do outside a production build
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('shows the size of the saved data, read when it opens', async () => {
    await start([attempt()]);
    $('openMenuBtn').click();
    expect($('savedSize').textContent).toBe('Saved data: 0.00 MB');
    expect($('savedSize').classList.contains('over')).toBe(false);
  });

  it('warns past 1 MB of saved data', async () => {
    await start([attempt({ location: 'x'.repeat(1_100_000) })]);
    $('openMenuBtn').click();
    expect($('savedSize').textContent).toBe('Saved data: 1.10 MB · over 1 MB');
    expect($('savedSize').classList.contains('over')).toBe(true);
  });

  it('opens and closes', async () => {
    await start([attempt()]);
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
      expect(alertMock).toHaveBeenCalledWith('No attempts to export.');
      expect(blob).toBeUndefined();
      expect($('menuSheet').classList.contains('active')).toBe(true);
    });

    it('downloads a clog 0.1.0 backup and closes the menu', async () => {
      const outcomes = [
        { name: 'zz', category: 'work' },
        { name: 'aa', category: 'success' },
      ];
      const kilter = attempt({
        id: 'k',
        activity: 'kilter',
        angle: '40',
        loggedAt: '2026-11-14T13:00:00Z',
        outcome: 'aa',
      });
      await start([attempt({ outcome: 'zz' }), kilter], outcomes);
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(downloadName).toBe('clog_backup_2026-11-15.json');
      expect(blob!.type).toBe('application/json;charset=utf-8;');
      expect(JSON.parse(await blob!.text())).toEqual({
        version: 'clog 0.1.0',
        exportedAt: NOW.toISOString(),
        outcomes: [outcomes[1], outcomes[0]],
        attempts: [attempt({ outcome: 'zz' }), kilter],
      });
      expect($('menuSheet').classList.contains('active')).toBe(false);
    });

    it('exports what another window saved meanwhile', async () => {
      await start(undefined);
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 'clog 0.1.0', outcomes: OUTCOMES, attempts: [attempt()] }),
      );
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(alertMock).not.toHaveBeenCalled();
      expect(JSON.parse(await blob!.text()).attempts).toEqual([attempt()]);
    });

    it("exports nothing when another window saved data this one can't read", async () => {
      await start([attempt()]);
      localStorage.setItem(STORAGE_KEY, NEWER);
      $('openMenuBtn').click();
      $('exportJsonBtn').click();
      expect(alertMock).toHaveBeenCalledWith(`Couldn't export: ${NEWER_PROBLEM}`);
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
      version: 'clog 0.1.0',
      exportedAt: '2026-11-16T09:00:00.000Z',
      outcomes: [{ name: 'send', category: 'success' }],
      attempts: [
        attempt({ id: 'b2', loggedAt: '2026-11-10T13:00:00Z', outcome: 'send' }),
        attempt({ id: 'b1', loggedAt: '2026-11-10T12:00:00Z', outcome: 'send' }),
      ],
    };

    it('replaces existing data after confirmation, ', async () => {
      await start([attempt()]);
      $('openMenuBtn').click();
      importFile(JSON.stringify(backup));
      await vi.waitFor(() =>
        expect(alertMock).toHaveBeenCalledWith('Successfully imported 2 attempts.'),
      );
      expect(confirmMock).toHaveBeenCalledWith(
        'Importing this backup will completely REPLACE your existing 1 local attempts with the 2 attempts from the file.\n\nProceed?',
      );
      expect(storedData().version).toBe('clog 0.1.0');
      expect(stored().map((a) => a.id)).toEqual(['b1', 'b2']);
      expect(storedOutcomes()).toEqual(backup.outcomes);
      expect(document.querySelectorAll('.attempt-card')).toHaveLength(2);
      expect(q('.attempt-status-badge').className).toContain('attempt-status-success');
      expect($('menuSheet').classList.contains('active')).toBe(false);
    });

    it('keeps data when the user cancels', async () => {
      confirmMock.mockReturnValue(false);
      await start([attempt()]);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(confirmMock).toHaveBeenCalled());
      expect(stored().map((a) => a.id)).toEqual(['a1']);
      expect(storedOutcomes()).toEqual(OUTCOMES);
      expect(alertMock).not.toHaveBeenCalled();
    });

    it('does not ask when there is no local data', async () => {
      await start(undefined, null);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(confirmMock).not.toHaveBeenCalled();
      expect(stored()).toHaveLength(2);
    });

    it('counts what another window saved meanwhile', async () => {
      await start(undefined, null);
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 'clog 0.1.0', outcomes: OUTCOMES, attempts: [attempt()] }),
      );
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(confirmMock.mock.calls[0][0]).toMatch(/REPLACE your existing 1 local attempts/);
      expect(stored()).toHaveLength(2);
    });

    it("replaces nothing that another window saved and this one can't read", async () => {
      await start([attempt()]);
      localStorage.setItem(STORAGE_KEY, NEWER);
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock).toHaveBeenCalledWith(`Couldn't import the backup: ${NEWER_PROBLEM}`);
      expect(confirmMock).not.toHaveBeenCalled();
      expect(localStorage.getItem(STORAGE_KEY)).toBe(NEWER);
    });

    it("replaces nothing when another window saves data this one can't read during the question", async () => {
      await start([attempt()]);
      confirmMock.mockImplementation(() => {
        localStorage.setItem(STORAGE_KEY, NEWER);
        return true;
      });
      importFile(JSON.stringify(backup));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock).toHaveBeenCalledWith(`Couldn't import the backup: ${NEWER_PROBLEM}`);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(NEWER);
    });

    it('refuses files with problems, listing them, and keeps everything', async () => {
      await start([attempt()]);
      const broken = {
        ...backup,
        attempts: [attempt({ id: 'x', outcome: 'sent', activity: 'ice' })],
      };
      importFile(JSON.stringify(broken));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock.mock.calls[0][0]).toBe(
        'Failed to import JSON file: Import refused: 2 problems\n' +
          '  attempt #1 (id x…): unknown activity "ice"\n' +
          '  attempt #1 (id x…): outcome "sent" is not defined',
      );
      expect(stored().map((a) => a.id)).toEqual(['a1']);
    });

    it('refuses old-format backups', async () => {
      await start([attempt()]);
      importFile(JSON.stringify({ ...backup, version: '1.2.0' }));
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock.mock.calls[0][0]).toMatch(/version "1\.2\.0" is not a clog backup version/);
      expect(stored().map((a) => a.id)).toEqual(['a1']);
    });

    it('imports a valid file without attempts (e.g. only outcomes)', async () => {
      await start([attempt()]);
      const outcomes = [{ name: 'send', category: 'success' }];
      importFile(JSON.stringify({ ...backup, outcomes, attempts: [] }));
      await vi.waitFor(() =>
        expect(alertMock).toHaveBeenCalledWith('Successfully imported 0 attempts.'),
      );
      expect(stored()).toEqual([]);
      expect(storedOutcomes()).toEqual(outcomes);
    });

    it('reports invalid JSON', async () => {
      await start([attempt()]);
      importFile('not json');
      await vi.waitFor(() => expect(alertMock).toHaveBeenCalled());
      expect(alertMock.mock.calls[0][0]).toMatch(/^Failed to import JSON file: /);
      expect(stored().map((a) => a.id)).toEqual(['a1']);
    });
  });
});
