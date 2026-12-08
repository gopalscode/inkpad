import type { Item } from '../items/types';
import { inside, label, lineH, link, shape, type Built, type StampDef, type StampStyle } from './build';

/** Sizes the diagrams share, page units. */
const CELL = 48;
const SMALL = 12;
const TEXT = 16;

const basic = (id: string, name: string, build: (st: StampStyle) => Built): StampDef => ({
  id,
  name,
  group: 'Basic',
  params: [],
  build: (_p, st) => build(st),
});

const one = (items: Item[], w: number, h: number): Built => ({ items, w, h });

/** A node of a linked list: a value box and a next box. */
function listNode(x: number, st: StampStyle, h = 44): Item[] {
  return [shape('rect', x, 0, 56, h, st), shape('rect', x + 56, 0, 28, h, st)];
}

const POINTER_NAMES = ['i', 'j', 'low', 'high', 'mid'];

export const STAMPS: StampDef[] = [
  // ---- Basic ----------------------------------------------------------------
  basic('box', 'Box', (st) => one([shape('rect', 0, 0, 120, 80, st)], 120, 80)),
  basic('rounded-box', 'Rounded box', (st) => one([shape('rounded-rect', 0, 0, 120, 80, st)], 120, 80)),
  basic('circle', 'Circle', (st) => one([shape('ellipse', 0, 0, 96, 96, st)], 96, 96)),
  basic('diamond', 'Diamond', (st) => one([shape('diamond', 0, 0, 120, 88, st)], 120, 88)),
  basic('triangle', 'Triangle', (st) => one([shape('triangle', 0, 0, 112, 96, st)], 112, 96)),
  basic('line', 'Line', (st) => one([link('line', 0, 0, 140, 0, st)], 140, 1)),
  basic('arrow', 'Arrow', (st) => one([link('arrow', 0, 0, 140, 0, st)], 140, 1)),
  basic('double-arrow', 'Double arrow', (st) => one([link('double-arrow', 0, 0, 140, 0, st)], 140, 1)),

  // ---- DSA ------------------------------------------------------------------
  {
    id: 'array',
    name: 'Array',
    group: 'DSA',
    params: [{ key: 'n', label: 'Length', min: 1, max: 64, default: 6 }],
    build: ({ n = 6 }, st) => {
      const items: Item[] = [];
      for (let i = 0; i < n; i++) items.push(shape('rect', i * CELL, 0, CELL, CELL, st));
      for (let i = 0; i < n; i++) items.push(label(String(i), i * CELL, CELL + 4, CELL, SMALL, st));
      return one(items, n * CELL, CELL + 4 + lineH(SMALL));
    },
  },
  {
    id: 'matrix',
    name: 'Matrix',
    group: 'DSA',
    params: [
      { key: 'rows', label: 'Rows', min: 1, max: 12, default: 3 },
      { key: 'cols', label: 'Columns', min: 1, max: 12, default: 3 },
    ],
    build: ({ rows = 3, cols = 3 }, st) => {
      const [c, off] = [40, 30];
      const items: Item[] = [];
      for (let r = 0; r < rows; r++)
        for (let k = 0; k < cols; k++) items.push(shape('rect', off + k * c, off + r * c, c, c, st));
      for (let k = 0; k < cols; k++) items.push(label(String(k), off + k * c, 0, c, SMALL, st));
      for (let r = 0; r < rows; r++) items.push(inside(String(r), 0, off + r * c, off - 4, c, SMALL, st));
      return one(items, off + cols * c, off + rows * c);
    },
  },
  {
    id: 'list-node',
    name: 'List node',
    group: 'DSA',
    params: [],
    build: (_p, st) => one([...listNode(0, st), link('arrow', 70, 22, 136, 22, st)], 136, 44),
  },
  {
    id: 'dlist-node',
    name: 'Doubly linked node',
    group: 'DSA',
    params: [],
    build: (_p, st) =>
      one(
        [shape('rect', 0, 0, 28, 44, st), shape('rect', 28, 0, 64, 44, st), shape('rect', 92, 0, 28, 44, st)],
        120,
        44,
      ),
  },
  {
    id: 'linked-list',
    name: 'Linked list',
    group: 'DSA',
    params: [{ key: 'n', label: 'Nodes', min: 1, max: 12, default: 4 }],
    build: ({ n = 4 }, st) => {
      const items: Item[] = [];
      const step = 136;
      for (let i = 0; i < n; i++) {
        const x = i * step;
        items.push(...listNode(x, st), link('arrow', x + 70, 22, x + (i < n - 1 ? step : 122), 22, st));
      }
      const end = (n - 1) * step + 124;
      items.push(inside('null', end, 0, 44, 44, SMALL, st));
      return one(items, end + 44, 44);
    },
  },
  {
    id: 'stack',
    name: 'Stack',
    group: 'DSA',
    params: [{ key: 'n', label: 'Slots', min: 1, max: 16, default: 4 }],
    build: ({ n = 4 }, st) => {
      const items: Item[] = [];
      for (let i = 0; i < n; i++) items.push(shape('rect', 64, i * 36, 96, 36, st));
      items.push(inside('top', 0, 0, 36, 36, SMALL, st), link('arrow', 36, 18, 60, 18, st));
      return one(items, 160, n * 36);
    },
  },
  {
    id: 'queue',
    name: 'Queue',
    group: 'DSA',
    params: [{ key: 'n', label: 'Slots', min: 1, max: 16, default: 5 }],
    build: ({ n = 5 }, st) => {
      const top = lineH(SMALL) + 2;
      if (n === 1) {
        // one slot is both ends: the label is wider than the slot, so the slot sits in the middle
        return one(
          [shape('rect', 18, top, 44, 44, st), label('front, rear', 0, 0, 80, SMALL, st)],
          80,
          top + 44,
        );
      }
      const items: Item[] = [];
      for (let i = 0; i < n; i++) items.push(shape('rect', i * 44, top, 44, 44, st));
      items.push(label('front', 0, 0, 44, SMALL, st), label('rear', (n - 1) * 44, 0, 44, SMALL, st));
      return one(items, n * 44, top + 44);
    },
  },
  {
    id: 'tree-node',
    name: 'Tree node',
    group: 'DSA',
    params: [],
    build: (_p, st) =>
      one(
        [
          shape('ellipse', 32, 0, 56, 56, st),
          link('line', 44, 50, 6, 100, st),
          link('line', 76, 50, 114, 100, st),
        ],
        120,
        100,
      ),
  },
  {
    id: 'binary-tree',
    name: 'Binary tree',
    group: 'DSA',
    params: [{ key: 'depth', label: 'Depth', min: 2, max: 4, default: 3 }],
    build: ({ depth = 3 }, st) => {
      const node = 40;
      const w = 2 ** (depth - 1) * 56;
      const centre = (l: number, k: number): [number, number] => [
        ((k + 0.5) * w) / 2 ** l,
        l * 72 + node / 2,
      ];
      const items: Item[] = [];
      for (let l = 0; l < depth; l++)
        for (let k = 0; k < 2 ** l; k++) {
          const [cx, cy] = centre(l, k);
          items.push(shape('ellipse', cx - node / 2, cy - node / 2, node, node, st));
          if (l + 1 < depth)
            for (const child of [2 * k, 2 * k + 1]) {
              const [x1, y1] = centre(l + 1, child);
              // from the edge of one circle to the edge of the other
              const d = Math.hypot(x1 - cx, y1 - cy);
              const [ux, uy] = [(x1 - cx) / d, (y1 - cy) / d];
              const r = node / 2;
              items.push(link('line', cx + ux * r, cy + uy * r, x1 - ux * r, y1 - uy * r, st));
            }
        }
      return one(items, w, (depth - 1) * 72 + node);
    },
  },
  {
    id: 'graph-node',
    name: 'Graph node',
    group: 'DSA',
    params: [],
    build: (_p, st) => one([shape('ellipse', 0, 0, 56, 56, st), inside('A', 0, 0, 56, 56, TEXT, st)], 56, 56),
  },
  {
    id: 'hash-table',
    name: 'Hash table',
    group: 'DSA',
    params: [{ key: 'k', label: 'Buckets', min: 1, max: 16, default: 5 }],
    build: ({ k = 5 }, st) => {
      const items: Item[] = [];
      for (let i = 0; i < k; i++) {
        items.push(shape('rect', 30, i * 36, 44, 36, st));
        items.push(inside(String(i), 0, i * 36, 26, 36, SMALL, st));
        items.push(link('arrow', 60, i * 36 + 18, 108, i * 36 + 18, st));
      }
      return one(items, 108, k * 36);
    },
  },
  {
    id: 'call-frame',
    name: 'Call stack frame',
    group: 'DSA',
    params: [],
    build: (_p, st) =>
      one(
        [
          shape('rounded-rect', 0, 0, 160, 96, st),
          label('f(n)', 0, 6, 160, TEXT, st),
          link('line', 0, 36, 160, 36, st),
        ],
        160,
        96,
      ),
  },
  {
    id: 'pointer',
    name: 'Pointer',
    group: 'DSA',
    params: [{ key: 'name', label: 'Name (i, j, low, high, mid)', min: 0, max: 4, default: 0 }],
    build: ({ name = 0 }, st) =>
      one(
        [link('arrow', 28, 60, 28, 0, st), label(POINTER_NAMES[name] ?? 'i', 0, 62, 56, TEXT, st)],
        56,
        62 + lineH(TEXT),
      ),
  },

  // ---- Flowchart ------------------------------------------------------------
  {
    id: 'start-end',
    name: 'Start or end',
    group: 'Flowchart',
    params: [],
    build: (_p, st) =>
      one([shape('rounded-rect', 0, 0, 140, 56, st), inside('Start', 0, 0, 140, 56, TEXT, st)], 140, 56),
  },
  {
    id: 'process',
    name: 'Process',
    group: 'Flowchart',
    params: [],
    build: (_p, st) =>
      one([shape('rect', 0, 0, 140, 64, st), inside('Process', 0, 0, 140, 64, TEXT, st)], 140, 64),
  },
  {
    id: 'decision',
    name: 'Decision',
    group: 'Flowchart',
    params: [],
    build: (_p, st) =>
      one([shape('diamond', 0, 0, 150, 96, st), inside('Condition?', 0, 0, 150, 96, 14, st)], 150, 96),
  },
  {
    id: 'io',
    name: 'Input or output',
    group: 'Flowchart',
    params: [],
    build: (_p, st) =>
      one(
        [
          shape('polygon', 0, 0, 150, 64, st, { points: [24, 0, 150, 0, 126, 64, 0, 64] }),
          inside('Input', 0, 0, 150, 64, TEXT, st),
        ],
        150,
        64,
      ),
  },

  // ---- Other ----------------------------------------------------------------
  {
    id: 'venn-2',
    name: 'Venn, two sets',
    group: 'Other',
    params: [],
    build: (_p, st) =>
      one(
        [
          shape('ellipse', 0, 0, 140, 140, st, { fill: 'tint' }),
          shape('ellipse', 90, 0, 140, 140, st, { fill: 'tint' }),
          inside('A', 16, 0, 48, 140, TEXT, st),
          inside('B', 166, 0, 48, 140, TEXT, st),
        ],
        230,
        140,
      ),
  },
  {
    id: 'venn-3',
    name: 'Venn, three sets',
    group: 'Other',
    params: [],
    build: (_p, st) =>
      one(
        [
          shape('ellipse', 0, 0, 140, 140, st, { fill: 'tint' }),
          shape('ellipse', 90, 0, 140, 140, st, { fill: 'tint' }),
          shape('ellipse', 45, 78, 140, 140, st, { fill: 'tint' }),
          inside('A', 16, 20, 48, 60, TEXT, st),
          inside('B', 166, 20, 48, 60, TEXT, st),
          inside('C', 91, 160, 48, 50, TEXT, st),
        ],
        230,
        218,
      ),
  },
  {
    id: 'number-line',
    name: 'Number line',
    group: 'Other',
    params: [{ key: 'r', label: 'From −r to r', min: 1, max: 10, default: 5 }],
    build: ({ r = 5 }, st) => {
      const gap = 32;
      const w = (2 * r + 2) * gap;
      const items: Item[] = [link('double-arrow', 0, 16, w, 16, st)];
      for (let k = -r; k <= r; k++) {
        const x = (k + r + 1) * gap;
        items.push(link('line', x, 10, x, 22, st), label(String(k), x - gap / 2, 24, gap, SMALL, st));
      }
      return one(items, w, 24 + lineH(SMALL));
    },
  },
  {
    id: 'axes',
    name: 'Coordinate axes',
    group: 'Other',
    params: [],
    build: (_p, st) =>
      one(
        [
          link('arrow', 20, 160, 220, 160, st),
          link('arrow', 40, 180, 40, 20, st),
          label('x', 204, 160 - lineH(TEXT) - 2, 26, TEXT, st),
          label('y', 44, 0, 26, TEXT, st),
        ],
        230,
        180,
      ),
  },
];

export function stampById(id: string): StampDef | undefined {
  return STAMPS.find((s) => s.id === id);
}
