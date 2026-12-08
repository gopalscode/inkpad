import { describe, expect, it } from 'vitest';
import { commandBytes, History, invert } from '../../src/model/history';
import { strokeBBox, type Command, type Stroke } from '../../src/model/types';

function stroke(id: string, nPoints = 4): Stroke {
  const points = new Float32Array(nPoints * 4);
  for (let i = 0; i < nPoints; i++) points.set([i * 10, i * 5, 0.5, i * 16], i * 4);
  return {
    id,
    pageId: 'p',
    tool: 'pen',
    pen: 'ballpoint',
    color: '#000',
    size: 4,
    opacity: 1,
    points,
    bbox: strokeBBox(points, 4),
    z: 1,
    createdAt: 0,
  };
}

describe('History', () => {
  it('undo returns the inverse and redo returns the original', () => {
    const h = new History();
    const s = stroke('a');
    h.push({ type: 'add', strokes: [s] });
    expect(h.undo()).toEqual({ type: 'remove', strokes: [s] });
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toEqual({ type: 'add', strokes: [s] });
    expect(h.canRedo).toBe(false);
  });

  it('pushing after an undo drops the redo tail', () => {
    const h = new History();
    h.push({ type: 'add', strokes: [stroke('a')] });
    h.undo();
    h.push({ type: 'add', strokes: [stroke('b')] });
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBeNull();
  });

  it('undo on empty history returns null', () => {
    expect(new History().undo()).toBeNull();
  });

  it('persistable keeps only the newest 200 entries and shifts the cursor', () => {
    const h = new History();
    for (let i = 0; i < 250; i++) h.push({ type: 'add', strokes: [stroke(`s${i}`)] });
    h.undo();
    const p = h.persistable();
    expect(p.entries).toHaveLength(200);
    expect((p.entries[0] as { strokes: Stroke[] }).strokes[0]!.id).toBe('s50');
    expect(p.cursor).toBe(199);
  });

  it('persistable drops oldest entries over the byte cap', () => {
    const h = new History();
    // each stroke: 1000 points * 16 bytes = 16_000 bytes + 200 overhead
    for (let i = 0; i < 10; i++) h.push({ type: 'add', strokes: [stroke(`s${i}`, 1000)] });
    const p = h.persistable(200, 50_000);
    expect(p.entries).toHaveLength(3);
    expect(p.cursor).toBe(3);
  });

  it('restores from persisted entries and cursor', () => {
    const s = stroke('a');
    const h = new History([{ type: 'add', strokes: [s] }], 1);
    expect(h.canUndo).toBe(true);
    expect(h.undo()).toEqual({ type: 'remove', strokes: [s] });
  });
});

describe('invert', () => {
  it('is its own inverse for every command type', () => {
    const a = stroke('a');
    const b = stroke('b');
    for (const c of [
      { type: 'add', strokes: [a] },
      { type: 'remove', strokes: [a] },
      { type: 'replace', removed: [a], added: [b] },
    ] as Command[]) {
      expect(invert(invert(c))).toEqual(c);
    }
    expect(invert({ type: 'replace', removed: [a], added: [b] })).toEqual({
      type: 'replace',
      removed: [b],
      added: [a],
    });
  });
});

describe('strokeBBox', () => {
  it('pads the point extent by half the size', () => {
    const pts = new Float32Array([0, 0, 0.5, 0, 10, 20, 0.5, 16]);
    expect(strokeBBox(pts, 4)).toEqual([-2, -2, 12, 22]);
  });
});

describe('transform and style commands', () => {
  it('a transform inverts to the inverse matrix over the same strokes', () => {
    const inv = invert({ type: 'transform', ids: ['a', 'b'], matrix: [2, 0, 0, 2, 10, 0] });
    expect(inv.type).toBe('transform');
    if (inv.type !== 'transform') return;
    expect(inv.ids).toEqual(['a', 'b']);
    inv.matrix.forEach((v, i) => expect(v).toBeCloseTo([0.5, 0, 0, 0.5, -5, 0][i]!));
  });

  it('a style command inverts by swapping before and after', () => {
    const cmd: Command = {
      type: 'style',
      ids: ['a'],
      before: [{ color: '#000000' }],
      after: [{ color: '#d14b3c' }],
    };
    expect(invert(cmd)).toEqual({
      type: 'style',
      ids: ['a'],
      before: [{ color: '#d14b3c' }],
      after: [{ color: '#000000' }],
    });
  });

  it('moving 2,000 strokes costs a few dozen KB of history, not copies of the strokes', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `01J${String(i).padStart(23, '0')}`);
    expect(commandBytes({ type: 'transform', ids, matrix: [1, 0, 0, 1, 5, 5] })).toBeLessThan(100_000);
  });
});
