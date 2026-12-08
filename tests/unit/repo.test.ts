import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openInkpadDB, type InkpadDB } from '../../src/storage/db';
import { PageRepo, type SaveStatus } from '../../src/storage/repo';
import { History } from '../../src/model/history';
import { strokeBBox, type Stroke } from '../../src/model/types';

let n = 0;
function stroke(id: string, z = 1): Stroke {
  const points = new Float32Array([0, 0, 0.5, 0, 10, 10, 0.7, 16]);
  return {
    id,
    pageId: 'p1',
    tool: 'pen',
    pen: 'fountain',
    color: '#111',
    size: 3,
    opacity: 1,
    points,
    bbox: strokeBBox(points, 3),
    z,
    createdAt: 1,
  };
}

let db: InkpadDB;
let statuses: SaveStatus[];
let repo: PageRepo;

beforeEach(async () => {
  db = await openInkpadDB(`test-${n++}`);
  statuses = [];
  repo = new PageRepo(db, (s) => statuses.push(s));
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

describe('openInkpadDB', () => {
  it('creates all stores from the brief and the pageId indexes', () => {
    expect([...db.objectStoreNames].sort()).toEqual([
      'assets',
      'folders',
      'items',
      'notebooks',
      'pages',
      'search',
      'settings',
      'snapshots',
      'strokes',
      'undo',
    ]);
    const tx = db.transaction(['strokes', 'items', 'snapshots']);
    for (const s of ['strokes', 'items', 'snapshots'] as const) {
      expect([...tx.objectStore(s).indexNames]).toContain('pageId');
    }
  });
});

describe('PageRepo', () => {
  it('ensureDefaultNotebook creates one infinite notebook with one page, idempotently', async () => {
    const a = await repo.ensureDefaultNotebook();
    const b = await repo.ensureDefaultNotebook();
    expect(b).toEqual(a);
    const nb = await db.get('notebooks', a.notebookId);
    expect(nb?.mode).toBe('infinite');
    expect(nb?.pageOrder).toEqual([a.pageId]);
    expect(await db.count('notebooks')).toBe(1);
  });

  it('add, remove and replace round-trip through loadStrokes', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const s1 = { ...stroke('s1', 1), pageId };
    const s2 = { ...stroke('s2', 2), pageId };
    const h = new History();
    h.push({ type: 'add', strokes: [s2, s1] });
    repo.apply(pageId, { type: 'add', strokes: [s2, s1] }, h.persistable());
    await repo.flush();
    const loaded = await repo.loadStrokes(pageId);
    expect(loaded.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(loaded[0]!.points).toBeInstanceOf(Float32Array);
    expect(Array.from(loaded[0]!.points)).toEqual(Array.from(s1.points));

    const s3 = { ...stroke('s3', 3), pageId };
    repo.apply(pageId, { type: 'replace', removed: [s1], added: [s3] }, h.persistable());
    repo.apply(pageId, { type: 'remove', strokes: [s2] }, h.persistable());
    await repo.flush();
    expect((await repo.loadStrokes(pageId)).map((s) => s.id)).toEqual(['s3']);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('persists history with its cursor in the same write', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const s = { ...stroke('s1'), pageId };
    const h = new History();
    h.push({ type: 'add', strokes: [s] });
    repo.apply(pageId, { type: 'add', strokes: [s] }, h.persistable());
    await repo.flush();
    const loaded = await repo.loadHistory(pageId);
    expect(loaded.cursor).toBe(1);
    expect(loaded.entries).toHaveLength(1);
    expect(await repo.loadHistory('nope')).toEqual({ entries: [], cursor: 0 });
  });

  it('bumps the page updatedAt on every write', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const before = (await db.get('pages', pageId))!.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    repo.apply(pageId, { type: 'add', strokes: [{ ...stroke('s1'), pageId }] }, { entries: [], cursor: 0 });
    await repo.flush();
    expect((await db.get('pages', pageId))!.updatedAt).toBeGreaterThan(before);
  });

  it('opens the transaction synchronously inside apply', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const spy = vi.spyOn(db, 'transaction');
    repo.apply(pageId, { type: 'add', strokes: [{ ...stroke('s1'), pageId }] }, { entries: [], cursor: 0 });
    expect(spy).toHaveBeenCalledTimes(1);
    await repo.flush();
  });

  it('reports error then retries until saved, preserving order', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const real = db.transaction.bind(db);
    let fail = 1;
    vi.spyOn(db, 'transaction').mockImplementation(((...args: Parameters<typeof real>) => {
      if (fail-- > 0) throw new Error('boom');
      return real(...args);
    }) as typeof db.transaction);
    const s1 = { ...stroke('s1'), pageId };
    repo.apply(pageId, { type: 'add', strokes: [s1] }, { entries: [], cursor: 0 });
    repo.apply(pageId, { type: 'remove', strokes: [s1] }, { entries: [], cursor: 0 });
    expect(statuses).toContain('error');
    await repo.flush();
    expect(statuses.at(-1)).toBe('saved');
    expect(await repo.loadStrokes(pageId)).toEqual([]);
  });

  it('saves and loads the view state', async () => {
    expect(await repo.loadView()).toBeNull();
    const v = { notebookId: 'n', pageId: 'p', x: 10, y: -5, zoom: 2, pen: 'brush' as const };
    await repo.saveView(v);
    expect(await repo.loadView()).toEqual(v);
  });
});
