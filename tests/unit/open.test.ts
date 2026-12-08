import { describe, expect, it, vi } from 'vitest';
import { openWithTimeout } from '../../src/storage/open';

describe('openWithTimeout', () => {
  it('returns the database when it opens in time', async () => {
    const db = { name: 'x' };
    await expect(openWithTimeout(() => Promise.resolve(db), 100)).resolves.toBe(db);
  });

  it('returns null when opening fails (private mode, quota, corrupt store)', async () => {
    await expect(openWithTimeout(() => Promise.reject(new Error('nope')), 100)).resolves.toBeNull();
  });

  it('returns null when opening hangs (another tab blocks the upgrade)', async () => {
    vi.useFakeTimers();
    const p = openWithTimeout(() => new Promise<object>(() => {}), 3000);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(p).resolves.toBeNull();
    vi.useRealTimers();
  });

  it('closes a database that opens after the timeout so it does not block later opens', async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    let resolve!: (v: { close: () => void }) => void;
    const p = openWithTimeout(() => new Promise<{ close: () => void }>((r) => (resolve = r)), 100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(p).resolves.toBeNull();
    resolve({ close });
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
