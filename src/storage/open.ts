/** How long boot waits for IndexedDB before starting with an unsaved in-memory page. */
export const OPEN_TIMEOUT_MS = 3000;

/**
 * Open the database, or resolve null if it fails or takes longer than timeoutMs. A connection that
 * arrives late is closed, so it can't block the reopen the repo will attempt.
 */
export function openWithTimeout<T extends object>(
  open: () => Promise<T>,
  timeoutMs = OPEN_TIMEOUT_MS,
): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve(null);
    }, timeoutMs);
    open().then(
      (db) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(db);
        } else (db as { close?: () => void }).close?.();
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}
