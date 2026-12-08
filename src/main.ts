import './styles/tokens.css';
import './styles/base.css';
import './styles/toolbar.css';
import { effect, signal } from './app/signal';
import { INK_TOOLS, ToolState } from './tools/state';
import { parseRoute } from './app/route';
import { Editor } from './editor/editor';
import { mountToolbar } from './ui/toolbar';
import { mountSelectionBar } from './ui/selectionBar';
import { mountHoldRing } from './ui/holdRing';
import { mountTextEditor } from './ui/textEditor';
import type { PaperSpec } from './canvas/paper';
import { debugEnabled, mountEventLog } from './app/eventlog';
import { openInkpadDB } from './storage/db';
import { PageRepo, type PersistedHistory, type SaveStatus } from './storage/repo';
import { openWithTimeout } from './storage/open';
import { ulid } from './model/ulid';
import type { Item } from './items/types';
import type { Stroke } from './model/types';

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const route = parseRoute(location.search);
  // read before the editor rewrites the URL to ?n=&p=
  let debug = false;
  try {
    debug = debugEnabled(location.search, localStorage);
  } catch {
    /* storage blocked: no debug log */
  }
  const db = await openWithTimeout(() => openInkpadDB());
  // No storage (private mode, blocked upgrade, quota): still let people write, marked "Not saved",
  // and keep trying to reconnect. Once it opens, the page is created and queued strokes replay.
  const saveStatus = signal<SaveStatus>(db ? 'saved' : 'error');
  const ids = { notebookId: route.n ?? ulid(), pageId: route.p ?? ulid() };
  const repo = new PageRepo(db, (s) => (saveStatus.value = s), {
    reopen: () => openInkpadDB(),
    onReconnect: (r) => r.ensurePage(ids.notebookId, ids.pageId),
  });

  let restore: Awaited<ReturnType<PageRepo['loadView']>> = null;
  let strokes: Stroke[] = [];
  let items: Item[] = [];
  let history: PersistedHistory = { entries: [], cursor: 0 };
  let paper: PaperSpec | undefined;
  if (db) {
    const def = await repo.ensureDefaultNotebook();
    const saved = await repo.loadView();
    ids.pageId = route.p ?? saved?.pageId ?? def.pageId;
    ids.notebookId = route.n ?? saved?.notebookId ?? def.notebookId;
    restore = saved && saved.pageId === ids.pageId ? saved : null;
    [strokes, items, history, paper] = await Promise.all([
      repo.loadStrokes(ids.pageId),
      repo.loadItems(ids.pageId),
      repo.loadHistory(ids.pageId),
      repo.loadPaper(ids.pageId),
    ]);
  }
  const { notebookId, pageId } = ids;

  const storedTools = db ? await repo.loadTools() : null;
  const tools = ToolState.fromJSON(storedTools);
  // an M1 install remembered its pen in the view
  if (storedTools === null && restore?.pen) tools.select(restore.pen);
  let toolsTimer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    // read every setting so any change re-runs this, then save once things settle
    for (const s of [
      tools.tool,
      tools.eraser,
      tools.lasso,
      tools.laser,
      tools.shape,
      tools.stampRecents,
      tools.recents,
      tools.favourites,
    ])
      void s.value;
    for (const t of INK_TOOLS) void tools.ink[t].value;
    clearTimeout(toolsTimer);
    toolsTimer = setTimeout(saveToolsNow, 300);
  });
  // iOS suspends timers once the app is put away, so a pending save goes out now
  function saveToolsNow() {
    clearTimeout(toolsTimer);
    toolsTimer = undefined;
    void repo.saveTools(tools.toJSON());
  }
  const flushTools = () => {
    if (toolsTimer !== undefined) saveToolsNow();
  };
  addEventListener('pagehide', flushTools);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushTools();
  });

  const editor = new Editor(
    app,
    repo,
    {
      notebookId,
      pageId,
      view: restore ? { x: restore.x, y: restore.y, zoom: restore.zoom } : { x: 0, y: 0, zoom: 1 },
      tools,
      strokes,
      items,
      history,
      paper,
    },
    { drawWithFinger: () => false, saveStatus },
  );
  mountToolbar(app, editor, saveStatus);
  mountSelectionBar(editor);
  mountHoldRing(editor);
  mountTextEditor(editor);
  if (debug) mountEventLog(document.body, __INKPAD_BUILD__);
  app.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error('[inkpad] failed to start', err);
  const app = document.getElementById('app');
  if (app) {
    const p = document.createElement('p');
    p.className = 'boot-error';
    p.textContent = 'Inkpad could not open its storage. Close other Inkpad tabs and reopen the app.';
    app.replaceChildren(p);
  }
});
