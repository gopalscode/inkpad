import { describe, expect, it } from 'vitest';
import { STAMPS, stampById } from '../../src/stamps/library';
import { placeStamp } from '../../src/stamps/build';
import type { Item } from '../../src/items/types';

const style = { color: '#1c1c1e', width: 2 };
const at = (def: (typeof STAMPS)[number], pick: 'min' | 'max' | 'default') =>
  Object.fromEntries(def.params.map((p) => [p.key, p[pick]]));

describe('stamps', () => {
  it('every stamp builds at its default, smallest and largest settings, inside its box', () => {
    for (const def of STAMPS)
      for (const pick of ['default', 'min', 'max'] as const) {
        const { items, w, h } = def.build(at(def, pick), style);
        expect(items.length, `${def.id} ${pick}`).toBeGreaterThan(0);
        for (const it of items) {
          const [x0, y0, x1, y1] = it.bbox;
          // a little slack for line width
          expect(x0, `${def.id} ${pick}`).toBeGreaterThanOrEqual(-style.width * 2);
          expect(y0, `${def.id} ${pick}`).toBeGreaterThanOrEqual(-style.width * 2);
          expect(x1, `${def.id} ${pick}`).toBeLessThanOrEqual(w + style.width * 2);
          expect(y1, `${def.id} ${pick}`).toBeLessThanOrEqual(h + style.width * 2);
        }
      }
  });

  it('covers the library: basic shapes, DSA, flowchart and other', () => {
    const groups = new Set(STAMPS.map((s) => s.group));
    expect([...groups].sort()).toEqual(['Basic', 'DSA', 'Flowchart', 'Other']);
    for (const id of [
      'array',
      'matrix',
      'linked-list',
      'stack',
      'queue',
      'binary-tree',
      'hash-table',
      'venn-3',
    ])
      expect(stampById(id), id).toBeDefined();
    expect(new Set(STAMPS.map((s) => s.id)).size).toBe(STAMPS.length);
  });

  it('an array of 64 has 64 cells and 64 index labels', () => {
    const { items } = stampById('array')!.build({ n: 64 }, style);
    expect(items.filter((i) => i.kind === 'shape')).toHaveLength(64);
    const labels = items.filter((i): i is Item & { kind: 'text' } => i.kind === 'text');
    expect(labels.map((l) => l.data.text)).toEqual(Array.from({ length: 64 }, (_, i) => String(i)));
  });

  it('a 12 × 12 matrix has 144 cells', () => {
    const { items } = stampById('matrix')!.build({ rows: 12, cols: 12 }, style);
    expect(items.filter((i) => i.kind === 'shape')).toHaveLength(144);
  });

  it('a complete binary tree of depth 4 has 15 nodes', () => {
    const { items } = stampById('binary-tree')!.build({ depth: 4 }, style);
    const nodes = items.filter((i) => i.kind === 'shape' && i.data.shape === 'ellipse');
    expect(nodes).toHaveLength(15);
  });

  it('placing gives fresh ids, one shared group, centred on the tap', () => {
    const def = stampById('array')!;
    const a = placeStamp(def, { n: 5 }, 400, 300, style, 'p1');
    const b = placeStamp(def, { n: 5 }, 400, 300, style, 'p1');
    expect(a).toHaveLength(10);
    expect(new Set(a.map((i) => i.group)).size).toBe(1);
    expect(a[0]!.group).not.toBe(b[0]!.group);
    expect(new Set([...a, ...b].map((i) => i.id)).size).toBe(20);
    expect(a.every((i) => i.pageId === 'p1')).toBe(true);
    const xs = a.flatMap((i) => [i.bbox[0], i.bbox[2]]);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(400, -1);
  });
});
