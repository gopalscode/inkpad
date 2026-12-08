import './styles/tokens.css';
import './styles/base.css';
import './styles/toolbar.css';
import { signal } from './app/signal';
import { parseRoute } from './app/route';
import { Editor } from './editor/editor';
import { mountToolbar } from './ui/toolbar';
import { openInkpadDB } from './storage/db';
import { PageRepo, type SaveStatus } from './storage/repo';

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const saveStatus = signal<SaveStatus>('saved');
  const db = await openInkpadDB();
  const repo = new PageRepo(db, (s) => (saveStatus.value = s));
  const def = await repo.ensureDefaultNotebook();
  const route = parseRoute(location.search);
  const saved = await repo.loadView();
  const pageId = route.p ?? saved?.pageId ?? def.pageId;
  const notebookId = route.n ?? saved?.notebookId ?? def.notebookId;
  const restore = saved && saved.pageId === pageId ? saved : null;

  const [strokes, history] = await Promise.all([repo.loadStrokes(pageId), repo.loadHistory(pageId)]);
  const editor = new Editor(
    app,
    repo,
    {
      notebookId,
      pageId,
      view: restore ? { x: restore.x, y: restore.y, zoom: restore.zoom } : { x: 0, y: 0, zoom: 1 },
      pen: restore?.pen ?? 'ballpoint',
      strokes,
      history,
    },
    { drawWithFinger: () => false, saveStatus },
  );
  mountToolbar(app, editor, saveStatus);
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
