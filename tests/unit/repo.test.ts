import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unwrap } from 'idb';
import { openInkpadDB, type InkpadDB } from '../../src/storage/db';
import { PageRepo, type SaveStatus } from '../../src/storage/repo';
import { History } from '../../src/model/history';
import { rect } from './fixtures';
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

  it('loadItems drops damaged item records instead of failing to open the page', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const good = { ...rect('good'), pageId };
    const noBox = { ...rect('nobox'), pageId, bbox: undefined };
    const badKind = { ...rect('kind'), pageId, kind: 'video' };
    const badMatrix = { ...rect('matrix'), pageId, transform: [1, 0, 0, 1, Number.NaN, 0] };
    const noData = { ...rect('data'), pageId, data: null };
    const badCells = {
      ...rect('cells'),
      pageId,
      kind: 'table',
      data: { cols: [80], rows: [30], cells: 'oops', color: '#111', size: 16 },
    };
    const tx = db.transaction('items', 'readwrite');
    for (const r of [good, noBox, badKind, badMatrix, noData, badCells]) await tx.store.put(r as never);
    await tx.done;
    expect((await repo.loadItems(pageId)).map((i) => i.id)).toEqual(['good']);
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

describe('PageRepo recovery', () => {
  function abortingTransactions(target: InkpadDB, count: number) {
    const real = target.transaction.bind(target);
    let left = count;
    return vi.spyOn(target, 'transaction').mockImplementation(((...args: Parameters<typeof real>) => {
      const tx = real(...args);
      if (left-- > 0) queueMicrotask(() => tx.abort());
      // idb wraps the spy's return value; hand back the raw transaction so it isn't wrapped twice
      return unwrap(tx) as unknown as typeof tx;
    }) as typeof target.transaction);
  }

  it('reopens the database when the connection is lost and saves what was drawn', async () => {
    const name = `test-${n++}`;
    const db1 = await openInkpadDB(name);
    const r = new PageRepo(db1, (s) => statuses.push(s), {
      baseBackoffMs: 5,
      reopen: () => openInkpadDB(name),
    });
    const { pageId } = await r.ensureDefaultNotebook();
    db1.close(); // iOS: "Connection to Indexed Database server lost"
    r.apply(pageId, { type: 'add', strokes: [{ ...stroke('s1'), pageId }] }, { entries: [], cursor: 0 });
    await r.flush();
    expect(statuses).toContain('error');
    expect(statuses.at(-1)).toBe('saved');
    expect((await r.loadStrokes(pageId)).map((s) => s.id)).toEqual(['s1']);
  });

  it('keeps write order when two in-flight writes both fail (add then undo stays undone)', async () => {
    const r = new PageRepo(db, (s) => statuses.push(s), { baseBackoffMs: 5 });
    const { pageId } = await r.ensureDefaultNotebook();
    abortingTransactions(db, 2);
    const s1 = { ...stroke('s1'), pageId };
    r.apply(pageId, { type: 'add', strokes: [s1] }, { entries: [{ type: 'add', strokes: [s1] }], cursor: 1 });
    r.apply(
      pageId,
      { type: 'remove', strokes: [s1] },
      { entries: [{ type: 'add', strokes: [s1] }], cursor: 0 },
    );
    await r.flush();
    expect(await r.loadStrokes(pageId)).toEqual([]);
    expect((await r.loadHistory(pageId)).cursor).toBe(0);
  });

  it('replays a later successful write after an earlier failed one, so the newest undo record wins', async () => {
    const r = new PageRepo(db, (s) => statuses.push(s), { baseBackoffMs: 5 });
    const { pageId } = await r.ensureDefaultNotebook();
    abortingTransactions(db, 1);
    const s1 = { ...stroke('s1', 1), pageId };
    const s2 = { ...stroke('s2', 2), pageId };
    const a = { type: 'add' as const, strokes: [s1] };
    const b = { type: 'add' as const, strokes: [s2] };
    r.apply(pageId, a, { entries: [a], cursor: 1 });
    r.apply(pageId, b, { entries: [a, b], cursor: 2 });
    await r.flush();
    expect((await r.loadStrokes(pageId)).map((s) => s.id)).toEqual(['s1', 's2']);
    expect((await r.loadHistory(pageId)).cursor).toBe(2);
  });

  it('works without a database until one can be opened, then creates the page it wrote to', async () => {
    const name = `test-${n++}`;
    let attempts = 0;
    const r = new PageRepo(null, (s) => statuses.push(s), {
      baseBackoffMs: 5,
      reopen: async () => {
        if (attempts++ === 0) throw new Error('blocked');
        return openInkpadDB(name);
      },
      onReconnect: (rr) => rr.ensurePage('nb', 'pg'),
    });
    r.apply('pg', { type: 'add', strokes: [{ ...stroke('s1'), pageId: 'pg' }] }, { entries: [], cursor: 0 });
    expect(statuses).toContain('error');
    await r.flush();
    expect((await r.loadStrokes('pg')).map((s) => s.id)).toEqual(['s1']);
    const fresh = await openInkpadDB(name);
    expect((await fresh.get('notebooks', 'nb'))?.pageOrder).toEqual(['pg']);
    expect(await fresh.get('pages', 'pg')).toBeTruthy();
    fresh.close();
  });

  it('ensurePage adds a missing page to an existing notebook once', async () => {
    const { notebookId } = await repo.ensureDefaultNotebook();
    await repo.ensurePage(notebookId, 'extra');
    await repo.ensurePage(notebookId, 'extra');
    expect((await db.get('notebooks', notebookId))!.pageOrder.filter((p) => p === 'extra')).toHaveLength(1);
  });
});

describe('tool settings', () => {
  it('round-trips through the settings store', async () => {
    const repo = new PageRepo(db, () => {});
    expect(await repo.loadTools()).toBeNull();
    await repo.saveTools({ tool: 'highlighter' });
    expect(await repo.loadTools()).toEqual({ tool: 'highlighter' });
  });

  it('is a no-op without a database', async () => {
    const repo = new PageRepo(null, () => {});
    await expect(repo.saveTools({ tool: 'eraser' })).resolves.toBeUndefined();
    await expect(repo.loadTools()).resolves.toBeNull();
  });
});

describe('transform and style saves', () => {
  it('write the resulting strokes, so replaying a save never moves a stroke twice', async () => {
    const s = stroke('t1', 1);
    repo.apply('p1', { type: 'add', strokes: [s] }, { entries: [], cursor: 0 });
    const moved = { ...s, points: new Float32Array([50, 50, 0.5, 0]) };
    const cmd = {
      type: 'transform' as const,
      ids: [s.id],
      matrix: [1, 0, 0, 1, 50, 50] as [number, number, number, number, number, number],
    };
    repo.apply('p1', cmd, { entries: [cmd], cursor: 1 }, [moved]);
    repo.apply('p1', cmd, { entries: [cmd], cursor: 1 }, [moved]); // a replay
    await repo.flush();
    const [stored] = await repo.loadStrokes('p1');
    expect(Array.from(stored!.points)).toEqual([50, 50, 0.5, 0]);
  });
});

describe('page paper', () => {
  it('a page starts dotted, and a chosen paper is saved on the page', async () => {
    const repo = new PageRepo(db, () => {});
    const { pageId } = await repo.ensureDefaultNotebook();
    expect((await repo.loadPaper(pageId)).template).toBe('dotted');
    await repo.setPaper(pageId, { template: 'ruled', color: 'theme' });
    expect((await repo.loadPaper(pageId)).template).toBe('ruled');
    expect((await db.get('pages', pageId))!.paper.template).toBe('ruled');
  });

  it('an unknown page or no database reads as dotted', async () => {
    expect((await new PageRepo(db, () => {}).loadPaper('nope')).template).toBe('dotted');
    expect((await new PageRepo(null, () => {}).loadPaper('nope')).template).toBe('dotted');
  });
});

describe('items', () => {
  it('an add holding a stroke and an item saves each in its own store, and undo history survives', async () => {
    const { pageId } = await repo.ensureDefaultNotebook();
    const r = { ...rect('i1'), pageId };
    const s = { ...stroke('s1'), pageId };
    const h = new History();
    const cmd = { type: 'add' as const, strokes: [s, r] };
    h.push(cmd);
    repo.apply(pageId, cmd, h.persistable());
    await repo.flush();
    expect((await repo.loadStrokes(pageId)).map((x) => x.id)).toEqual(['s1']);
    expect((await repo.loadItems(pageId)).map((x) => x.id)).toEqual(['i1']);
    expect((await db.get('items', 'i1'))!.kind).toBe('shape');

    // reopen: the history replays, and undoing removes the item from its store
    const back = await repo.loadHistory(pageId);
    const reopened = new History(back.entries, back.cursor);
    const undo = reopened.undo()!;
    repo.apply(pageId, undo, reopened.persistable());
    await repo.flush();
    expect(await repo.loadItems(pageId)).toEqual([]);
    expect(await repo.loadStrokes(pageId)).toEqual([]);
  });

  it('a transform of an item writes the moved item', async () => {
    const r = rect('i2');
    repo.apply(
      'p1',
      { type: 'transform', ids: ['i2'], matrix: [1, 0, 0, 1, 5, 5] },
      { entries: [], cursor: 0 },
      [{ ...r, transform: [1, 0, 0, 1, 5, 5] }],
    );
    await repo.flush();
    expect((await db.get('items', 'i2'))!.transform).toEqual([1, 0, 0, 1, 5, 5]);
  });
});
