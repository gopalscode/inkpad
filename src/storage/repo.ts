import { isValidItem } from '../items/validate';
import { ulid } from '../model/ulid';
import type { Command, ID, Stroke, ViewState } from '../model/types';
import { isItem, type Element, type Item } from '../items/types';
import type { InkpadDB, Notebook, Page } from './db';
import { normalizePaper, type PaperSpec } from '../canvas/paper';

export type SaveStatus = 'saving' | 'saved' | 'error';
export type PersistedHistory = { entries: Command[]; cursor: number };
interface Op {
  seq: number;
  pageId: ID;
  cmd: Command;
  history: PersistedHistory;
  /** Resulting strokes for transform and style commands. */
  puts: Element[];
  done: boolean;
}

export interface PageRepoOptions {
  baseBackoffMs?: number;
  /** Opens a fresh connection; used when the current one is lost (iOS drops it after backgrounding). */
  reopen?: () => Promise<InkpadDB>;
  /** Runs after a successful reopen, before queued writes replay. */
  onReconnect?: (repo: PageRepo) => Promise<void>;
}

const VIEW_KEY = 'view';
const TOOLS_KEY = 'tools';
const MAX_BACKOFF_MS = 30_000;

function isConnectionError(err: unknown): boolean {
  const name = (err as { name?: string })?.name ?? '';
  const msg = String((err as { message?: string })?.message ?? '').toLowerCase();
  return (
    name === 'InvalidStateError' ||
    name === 'UnknownError' ||
    msg.includes('connection') ||
    msg.includes('closing')
  );
}

/**
 * Writes open synchronously in apply(), so a pen-up is durable as soon as IndexedDB commits, even if
 * the app is killed right after. On any failure the repo switches to recovery: new writes queue, and
 * every unconfirmed write (including later ones that already committed) replays one at a time in order,
 * reconnecting first if the connection was lost. Replays are idempotent puts and deletes.
 */
export class PageRepo {
  private seq = 0;
  private unconfirmed: Op[] = [];
  private inFlight = 0;
  private recovering = false;
  private replaying = false;
  private needReopen = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff: number;
  private readonly baseBackoffMs: number;
  private idleWaiters: (() => void)[] = [];

  constructor(
    private db: InkpadDB | null,
    private onStatus: (s: SaveStatus) => void,
    private opts: PageRepoOptions = {},
  ) {
    this.baseBackoffMs = opts.baseBackoffMs ?? 1000;
    this.backoff = this.baseBackoffMs;
    this.needReopen = db === null;
  }

  private get conn(): InkpadDB {
    if (!this.db) throw new Error('no database connection');
    return this.db;
  }

  async ensureDefaultNotebook(): Promise<{ notebookId: ID; pageId: ID }> {
    const existing = (await this.conn.getAll('notebooks')).find((n) => !n.deletedAt && n.pageOrder.length);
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
      paper: { template: 'dotted', color: 'theme' },
      tags: [],
      favorite: false,
      pinned: false,
      pageOrder: [pageId],
      createdAt: now,
      updatedAt: now,
    };
    const page: Page = { id: pageId, notebookId, paper: notebook.paper, bookmarked: false, updatedAt: now };
    const tx = this.conn.transaction(['notebooks', 'pages'], 'readwrite');
    await Promise.all([
      tx.objectStore('notebooks').put(notebook),
      tx.objectStore('pages').put(page),
      tx.done,
    ]);
    return { notebookId, pageId };
  }

  async loadStrokes(pageId: ID): Promise<Stroke[]> {
    const strokes = await this.conn.getAllFromIndex('strokes', 'pageId', pageId);
    return strokes.sort((a, b) => a.z - b.z);
  }

  async loadItems(pageId: ID): Promise<Item[]> {
    const all: unknown[] = await this.conn.getAllFromIndex('items', 'pageId', pageId);
    const items = all.filter(isValidItem);
    if (items.length < all.length) console.warn(`Skipped ${all.length - items.length} damaged item(s)`);
    return items;
  }

  async loadHistory(pageId: ID): Promise<PersistedHistory> {
    const rec = await this.conn.get('undo', pageId);
    return rec ? { entries: rec.entries, cursor: rec.cursor } : { entries: [], cursor: 0 };
  }

  /**
   * Save one command. transform and style commands are compact in history, so the caller also
   * passes the resulting strokes (puts): writing them is idempotent, so a replay can't apply a move
   * twice.
   */
  apply(pageId: ID, cmd: Command, history: PersistedHistory, puts: Element[] = []): void {
    const op: Op = { seq: ++this.seq, pageId, cmd, history, puts, done: false };
    this.unconfirmed.push(op);
    this.onStatus(this.recovering ? 'error' : 'saving');
    if (this.recovering) return;
    let done: Promise<void>;
    try {
      done = this.startTransaction(op);
    } catch (err) {
      this.enterRecovery(err);
      return;
    }
    this.inFlight++;
    done.then(
      () => {
        this.inFlight--;
        op.done = true;
        while (this.unconfirmed[0]?.done) this.unconfirmed.shift();
        this.settle();
      },
      (err) => {
        this.inFlight--;
        this.enterRecovery(err);
      },
    );
  }

  private startTransaction({ pageId, cmd, history, puts }: Op): Promise<void> {
    const tx = this.conn.transaction(['strokes', 'items', 'undo', 'pages'], 'readwrite');
    const strokes = tx.objectStore('strokes');
    const items = tx.objectStore('items');
    const toDelete = cmd.type === 'remove' ? cmd.strokes : cmd.type === 'replace' ? cmd.removed : [];
    const toPut = cmd.type === 'add' ? cmd.strokes : cmd.type === 'replace' ? cmd.added : puts;
    // request failures surface through tx.done; swallow them per request to avoid unhandled rejections
    const quiet = (p: Promise<unknown>) => void p.catch(() => {});
    for (const e of toDelete) quiet(isItem(e) ? items.delete(e.id) : strokes.delete(e.id));
    for (const e of toPut) quiet(isItem(e) ? items.put(e) : strokes.put(e));
    quiet(tx.objectStore('undo').put({ pageId, entries: history.entries, cursor: history.cursor }));
    const pages = tx.objectStore('pages');
    quiet(
      pages.get(pageId).then((p) => {
        if (p) quiet(pages.put({ ...p, updatedAt: Date.now() }));
      }),
    );
    const done = tx.done;
    quiet(done);
    return done;
  }

  private enterRecovery(err: unknown): void {
    console.warn('[inkpad] save failed, will retry', err instanceof Error ? err.message : err);
    if (isConnectionError(err) || !this.db) this.needReopen = true;
    this.recovering = true;
    this.onStatus('error');
    this.scheduleRetry();
  }

  private scheduleRetry(delay = this.backoff): void {
    if (this.retryTimer || this.replaying) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.replay();
    }, delay);
  }

  /** Retry now instead of waiting for the backoff (e.g. when the app is being hidden). */
  retryNow(): void {
    if (!this.recovering) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    void this.replay();
  }

  private async replay(): Promise<void> {
    if (this.replaying) return;
    if (this.inFlight > 0) return this.scheduleRetry(20);
    this.replaying = true;
    try {
      if (this.needReopen && this.opts.reopen) {
        try {
          this.db?.close();
        } catch {
          /* already closed */
        }
        this.db = await this.opts.reopen();
        this.needReopen = false;
        await this.opts.onReconnect?.(this);
      }
      while (this.unconfirmed.length) {
        await this.startTransaction(this.unconfirmed[0]!);
        this.unconfirmed.shift();
      }
      this.recovering = false;
      this.backoff = this.baseBackoffMs;
    } catch (err) {
      console.warn('[inkpad] retry failed', err instanceof Error ? err.message : err);
      if (isConnectionError(err) || !this.db) this.needReopen = true;
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    } finally {
      this.replaying = false;
    }
    if (this.recovering) {
      this.onStatus('error');
      this.scheduleRetry();
    } else this.settle();
  }

  private settle(): void {
    if (this.inFlight === 0 && this.unconfirmed.length === 0 && !this.recovering) {
      this.onStatus('saved');
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
    }
  }

  /** Resolves once every queued and in-flight write has committed. */
  flush(): Promise<void> {
    if (this.inFlight === 0 && this.unconfirmed.length === 0 && !this.recovering) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  /** Make sure the notebook and page a write targets exist (after offline-first starts or odd URLs). */
  async ensurePage(notebookId: ID, pageId: ID): Promise<void> {
    const db = this.conn;
    const tx = db.transaction(['notebooks', 'pages'], 'readwrite');
    const notebooks = tx.objectStore('notebooks');
    const pages = tx.objectStore('pages');
    const now = Date.now();
    const nb = await notebooks.get(notebookId);
    const paper: PaperSpec = { template: 'dotted', color: 'theme' };
    if (!nb) {
      await notebooks.put({
        id: notebookId,
        folderId: null,
        title: 'My notes',
        cover: { color: 'ink' },
        mode: 'infinite',
        paper,
        tags: [],
        favorite: false,
        pinned: false,
        pageOrder: [pageId],
        createdAt: now,
        updatedAt: now,
      });
    } else if (!nb.pageOrder.includes(pageId)) {
      await notebooks.put({ ...nb, pageOrder: [...nb.pageOrder, pageId], updatedAt: now });
    }
    if (!(await pages.get(pageId))) {
      await pages.put({ id: pageId, notebookId, paper, bookmarked: false, updatedAt: now });
    }
    await tx.done;
  }

  /** Best effort: losing the last view position is harmless, so failures are swallowed. */
  async saveView(v: ViewState): Promise<void> {
    if (!this.db) return;
    try {
      await this.db.put('settings', { key: VIEW_KEY, value: v });
    } catch {
      /* the next save or a reconnect will write it */
    }
  }

  /** The page's paper. Anything missing or unknown (and v0.1's 'blank') reads as dotted. */
  async loadPaper(pageId: ID): Promise<PaperSpec> {
    if (!this.db) return normalizePaper(null);
    try {
      return normalizePaper((await this.db.get('pages', pageId))?.paper);
    } catch {
      return normalizePaper(null);
    }
  }

  /** Save the page's paper at once. Best effort: the page itself is never at risk. */
  async setPaper(pageId: ID, paper: PaperSpec): Promise<void> {
    if (!this.db) return;
    try {
      const tx = this.db.transaction('pages', 'readwrite');
      const page = await tx.store.get(pageId);
      if (page) await tx.store.put({ ...page, paper, updatedAt: Date.now() });
      await tx.done;
    } catch {
      /* choosing again writes it again */
    }
  }

  /** Tool picker settings (ToolState.toJSON). Best effort, like the view. */
  async saveTools(v: unknown): Promise<void> {
    if (!this.db) return;
    try {
      await this.db.put('settings', { key: TOOLS_KEY, value: v });
    } catch {
      /* the next change writes it again */
    }
  }

  /** Raw stored value; ToolState.fromJSON validates it. */
  async loadTools(): Promise<unknown> {
    if (!this.db) return null;
    const rec = await this.db.get('settings', TOOLS_KEY);
    return rec?.value ?? null;
  }

  async loadView(): Promise<ViewState | null> {
    const rec = await this.conn.get('settings', VIEW_KEY);
    return (rec?.value as ViewState | undefined) ?? null;
  }
}
