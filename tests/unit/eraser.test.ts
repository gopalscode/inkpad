import { describe, expect, it } from 'vitest';
import { EraseSession, eraseHits, eraserRadius, splitStroke } from '../../src/tools/eraser';
import { History } from '../../src/model/history';
import { strokeBBox, type Stroke } from '../../src/model/types';
import type { Element } from '../../src/items/types';

/** Horizontal stroke from x=0 to x=100 at y, 11 points. */
function hline(id: string, y = 0, size = 2): Stroke {
  const n = 11;
  const points = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) points.set([i * 10, y, 0.5, i * 10], i * 4);
  return {
    id,
    pageId: 'p',
    tool: 'pen',
    pen: 'ballpoint',
    color: '#000',
    size,
    opacity: 1,
    points,
    bbox: strokeBBox(points, size),
    z: 1,
    createdAt: 0,
  };
}

const xs = (s: Stroke) => Array.from(s.points).filter((_, i) => i % 4 === 0);

describe('eraseHits', () => {
  it('returns only strokes the eraser path touches', () => {
    const a = hline('a', 0);
    const b = hline('b', 100);
    expect(eraseHits([a, b], [50, -20, 50, 20], 4)).toEqual(['a']);
  });

  it('accounts for the stroke width', () => {
    const thick = hline('t', 0, 12);
    expect(eraseHits([thick], [50, 9, 60, 9], 3)).toEqual(['t']);
    expect(eraseHits([hline('n', 0, 1)], [50, 9, 60, 9], 3)).toEqual([]);
  });

  it('a single-point eraser tap hits a dot', () => {
    const dot = { ...hline('d'), points: new Float32Array([5, 5, 0.5, 0]) };
    expect(eraseHits([dot], [6, 6], 3)).toEqual(['d']);
  });
});

describe('splitStroke (partial eraser)', () => {
  it('erasing the start leaves one fragment', () => {
    const f = splitStroke(hline('s'), [0, -10, 0, 10], 8);
    expect(f).toHaveLength(1);
    expect(Math.min(...xs(f[0]!))).toBeGreaterThan(5);
  });

  it('erasing the end leaves one fragment', () => {
    const f = splitStroke(hline('s'), [100, -10, 100, 10], 8);
    expect(f).toHaveLength(1);
    expect(Math.max(...xs(f[0]!))).toBeLessThan(95);
  });

  it('erasing the middle leaves two fragments with new ids', () => {
    const s = hline('s');
    const f = splitStroke(s, [50, -10, 50, 10], 8);
    expect(f).toHaveLength(2);
    expect(f.every((p) => p.id !== s.id)).toBe(true);
    expect(Math.max(...xs(f[0]!))).toBeLessThan(45);
    expect(Math.min(...xs(f[1]!))).toBeGreaterThan(55);
  });

  it('fragments keep the original points, adding only one point at each cut', () => {
    // reach = 8 + 1 = 9, so x in [41, 59] is erased; the cut points sit just outside it
    const [a, b] = splitStroke(hline('s'), [50, -10, 50, 10], 8);
    const ax = xs(a!);
    const bx = xs(b!);
    expect(ax.slice(0, -1)).toEqual([0, 10, 20, 30, 40]);
    expect(ax.at(-1)).toBeGreaterThan(40);
    expect(ax.at(-1)).toBeLessThan(41);
    expect(bx.slice(1)).toEqual([60, 70, 80, 90, 100]);
    expect(bx[0]).toBeGreaterThan(59);
    expect(bx[0]).toBeLessThan(60);
  });

  it('erasing the whole stroke leaves nothing', () => {
    expect(splitStroke(hline('s'), [-10, 0, 110, 0], 8)).toEqual([]);
  });

  it('a stroke the eraser misses comes back unchanged', () => {
    const s = hline('s');
    expect(splitStroke(s, [50, 50, 60, 50], 4)).toEqual([s]);
  });

  it('never produces fragments with fewer than 2 points', () => {
    const s = hline('s');
    const path: number[] = [];
    for (let x = 5; x <= 95; x += 20) path.push(x, -10, x, 10, x + 2, -10);
    for (const f of splitStroke(s, path, 3)) expect(f.points.length / 4).toBeGreaterThanOrEqual(2);
  });

  it('fragments keep style and get recomputed bboxes', () => {
    const s = { ...hline('s'), color: '#d14b3c', pen: 'fountain' as const };
    const [a] = splitStroke(s, [100, -10, 100, 10], 8);
    expect(a).toMatchObject({ color: '#d14b3c', pen: 'fountain', pageId: 'p', z: 1 });
    expect(a!.bbox[2]).toBeLessThan(s.bbox[2]);
  });

  it('undo of the resulting replace restores the original', () => {
    const s = hline('s');
    const frags = splitStroke(s, [50, -10, 50, 10], 8);
    const h = new History();
    h.push({ type: 'replace', removed: [s], added: frags });
    expect(h.undo()).toEqual({ type: 'replace', removed: frags, added: [s] });
  });
});

describe('eraserRadius', () => {
  it('converts a screen diameter to page units at the current zoom', () => {
    expect(eraserRadius(16, 1)).toBe(8);
    expect(eraserRadius(16, 2)).toBe(4);
    expect(eraserRadius(16, 0.5)).toBe(16);
  });
});

describe('EraseSession', () => {
  const vline = (x: number) => [x, -20, x, 20];
  const ids = (ss: Element[]) => ss.map((s) => s.id).sort();

  it('whole-stroke mode hides each touched stroke at once and ends as one replace', () => {
    const a = hline('a', 0);
    const b = hline('b', 50);
    const e = new EraseSession('stroke', 3);
    const d = e.step(vline(50), [a, b]);
    expect(ids(d.removed)).toEqual(['a']);
    expect(d.added).toEqual([]);
    expect(e.finish()).toEqual({ type: 'replace', removed: [a], added: [] });
  });

  it('partial mode splits, then splits its own fragments, and the command only names originals and survivors', () => {
    const a = hline('a');
    const e = new EraseSession('partial', 3);
    const first = e.step(vline(50), [a]);
    expect(ids(first.removed)).toEqual(['a']);
    expect(first.added).toHaveLength(2);
    const left = (first.added as Stroke[]).find((s) => s.points[0] === 0)!;
    const second = e.step(vline(20), [left]);
    expect(ids(second.removed)).toEqual([left.id]);
    const cmd = e.finish()!;
    expect(cmd.type).toBe('replace');
    if (cmd.type !== 'replace') return;
    expect(cmd.removed).toEqual([a]);
    expect(cmd.added).toHaveLength(3); // [0..10], [30..40], [60..100]
    expect(cmd.added.some((s) => s.id === left.id)).toBe(false);
    for (const s of cmd.added as Stroke[]) expect(s.points.length).toBeGreaterThanOrEqual(8);
  });

  it('a fragment erased completely leaves nothing behind', () => {
    const a = hline('a');
    const e = new EraseSession('partial', 3);
    const { added } = e.step(vline(50), [a]);
    const right = (added as Stroke[]).find((s) => s.points[0]! > 50)!;
    e.step([55, 0, 100, 0], [right]);
    const cmd = e.finish();
    expect(cmd && cmd.type === 'replace' && (cmd.added as Stroke[]).every((s) => s.points[0]! < 50)).toBe(
      true,
    );
  });

  it('touching nothing produces no command', () => {
    const e = new EraseSession('partial', 3);
    expect(e.step(vline(500), [hline('a')])).toEqual({ removed: [], added: [] });
    expect(e.finish()).toBeNull();
  });

  it('cancel tells the caller how to put the page back', () => {
    const a = hline('a');
    const e = new EraseSession('partial', 3);
    const { added } = e.step(vline(50), [a]);
    const undo = e.cancel();
    expect(ids(undo.removed)).toEqual(ids(added));
    expect(undo.added).toEqual([a]);
    expect(e.finish()).toBeNull();
  });

  it('a scribble across a dense stroke never leaves a fragment under 2 points', () => {
    let shown: Element[] = [hline('a')];
    const e = new EraseSession('partial', 1);
    for (let x = 3; x < 100; x += 7) {
      const d = e.step(vline(x), shown);
      shown = shown.filter((s) => !d.removed.includes(s)).concat(d.added);
    }
    const cmd = e.finish();
    if (cmd?.type === 'replace')
      for (const s of cmd.added as Stroke[]) expect(s.points.length).toBeGreaterThanOrEqual(8);
  });
});
