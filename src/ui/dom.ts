import type { Result } from '../store';

/**
 * Says in a popup why a change to the saved data didn't happen, and returns whether it did.
 * `what` says what didn't happen, e.g. "Couldn't save the attempt". Unreadable saved data needs
 * no popup: the problem screen replaces the app and says why.
 */
export function reported(result: Result, what: string): boolean {
  if (result.ok) return true;
  if (result.reason === 'storage') {
    alert(
      `${what}: ${result.message}\n\nThe browser's storage may be full, or blocked for this site.`,
    );
  } else if (result.reason === 'gone') {
    alert(`${what}: ${result.message}.`);
  }
  return false;
}

/** Triggers a browser download of a text file. */
export function downloadFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Defer revocation: WebKit / iOS Safari fetches the blob URL asynchronously after click().
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Which sides of a sideways-scrolling row have more content to swipe to. */
export interface ScrollFades {
  left: boolean;
  right: boolean;
}

export function scrollFades(row: HTMLElement): ScrollFades {
  const more = row.scrollWidth - row.clientWidth;
  return { left: row.scrollLeft > 1, right: more - row.scrollLeft > 1 };
}
