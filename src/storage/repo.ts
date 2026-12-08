import { ulid } from '../model/ulid';
import type { Command, ID, Stroke, ViewState } from '../model/types';
import type { InkpadDB, Notebook, Page } from './db';

export type SaveStatus = 'saving' | 'saved' | 'error';
type PersistedHistory = { entries: Command[]; cursor: number };
interface Op {
  pageId: ID;
  cmd: Command;
  history: PersistedHistory;
}

const VIEW_KEY = 'view';
const MAX_BACKOFF_MS = 30_000;

/**
 * Writes are opened synchronously in apply() so a pen-up is durable as soon as IndexedDB commits,
 * even if the app is killed right after. A failed write blocks later writes (to keep order) and
 * retries with exponential backoff.
 */
export class PageRepo {
  private inFlight = 0;
  private failed: Op[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff: number;
  private idleWaiters: (() => void)[] = [];

  constructor(
    private db: InkpadDB,
    private onStatus: (s: SaveStatus) => void,
    private baseBackoffMs = 1000,
  ) {
    this.backoff = baseBackoffMs;
  }

  async ensureDefaultNotebook(): Promise<{ notebookId: ID; pageId: ID }> {
    const existing = (await this.db.getAll('notebooks')).find((n) => !n.deletedAt && n.pageOrder.length);
    if (existing) return { notebookId: existing.id, pageId: existing.pageOrder[0]! };
    const now = Date.now();
    const notebookId = ulid(now);
    const pageId = ulid(now);
    const notebook: Notebook = {
      id: notebookId,
      folderId: null,
      title: 'My notes',
      cover: { color: 'ink' },
      mode: 'infinite',
      paper: { template: 'blank', color: 'theme' },
      tags: [],
      favorite: false,
      pinned: false,
      pageOrder: [pageId],
      createdAt: now,
      updatedAt: now,
    };
    const page: Page = { id: pageId, notebookId, paper: notebook.paper, bookmarked: false, updatedAt: now };
    const tx = this.db.transaction(['notebooks', 'pages'], 'readwrite');
    await Promise.all([
      tx.objectStore('notebooks').put(notebook),
      tx.objectStore('pages').put(page),
      tx.done,
    ]);
    return { notebookId, pageId };
  }

  async loadStrokes(pageId: ID): Promise<Stroke[]> {
    const strokes = await this.db.getAllFromIndex('strokes', 'pageId', pageId);
    return strokes.sort((a, b) => a.z - b.z);
  }

  async loadHistory(pageId: ID): Promise<PersistedHistory> {
    const rec = await this.db.get('undo', pageId);
    return rec ? { entries: rec.entries, cursor: rec.cursor } : { entries: [], cursor: 0 };
  }

  apply(pageId: ID, cmd: Command, history: PersistedHistory): void {
    const op = { pageId, cmd, history };
    if (this.failed.length) {
      this.failed.push(op);
      return;
    }
    this.write(op);
  }

  private write(op: Op): void {
    this.onStatus('saving');
    let done: Promise<void>;
    try {
      done = this.startTransaction(op);
    } catch (err) {
      this.fail(op, err);
      return;
    }
    this.inFlight++;
    done.then(
      () => {
        this.inFlight--;
        this.backoff = this.baseBackoffMs;
        this.settle();
      },
      (err) => {
        this.inFlight--;
        this.fail(op, err);
      },
    );
  }

  private startTransaction({ pageId, cmd, history }: Op): Promise<void> {
    const tx = this.db.transaction(['strokes', 'undo', 'pages'], 'readwrite');
    const strokes = tx.objectStore('strokes');
    const toDelete = cmd.type === 'add' ? [] : cmd.type === 'remove' ? cmd.strokes : cmd.removed;
    const toPut = cmd.type === 'add' ? cmd.strokes : cmd.type === 'replace' ? cmd.added : [];
    for (const s of toDelete) void strokes.delete(s.id);
    for (const s of toPut) void strokes.put(s);
    void tx.objectStore('undo').put({ pageId, entries: history.entries, cursor: history.cursor });
    const pages = tx.objectStore('pages');
    void pages.get(pageId).then((p) => {
      if (p) void pages.put({ ...p, updatedAt: Date.now() });
    });
    return tx.done;
  }

  private fail(op: Op, err: unknown): void {
    console.warn('[inkpad] save failed, will retry', err instanceof Error ? err.message : err);
    this.failed.unshift(op);
    this.onStatus('error');
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
      const pending = this.failed;
      this.failed = [];
      for (let i = 0; i < pending.length; i++) {
        if (this.failed.length) {
          this.failed.push(...pending.slice(i));
          break;
        }
        this.write(pending[i]!);
      }
      this.settle();
    }, this.backoff);
  }

  private settle(): void {
    if (this.inFlight === 0 && this.failed.length === 0) {
      this.onStatus('saved');
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
    }
  }

  /** Resolves once every queued and in-flight write has committed. */
  flush(): Promise<void> {
    if (this.inFlight === 0 && this.failed.length === 0) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  async saveView(v: ViewState): Promise<void> {
    await this.db.put('settings', { key: VIEW_KEY, value: v });
  }

  async loadView(): Promise<ViewState | null> {
    const rec = await this.db.get('settings', VIEW_KEY);
    return (rec?.value as ViewState | undefined) ?? null;
  }
}
