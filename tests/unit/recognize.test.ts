import { describe, expect, it } from 'vitest';
import { recognize } from '../../src/ink/recognize';
import { recognizedItem } from '../../src/items/shapes';
import { itemCorners } from '../../src/items/geometry';

/** Seeded random in [0, 1): the same jitter on every run. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points along a polyline, about every 4 units, as stroke samples (x, y, p, t), jittered ±3 % of the size. */
function stroke(corners: [number, number][], seed = 1, jitter = 0.03): number[] {
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const r = rng(seed);
  const out: number[] = [];
  let t = 0;
  for (let i = 0; i + 1 < corners.length; i++) {
    const [ax, ay] = corners[i]!;
    const [bx, by] = corners[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 4));
    for (let k = 0; k < n; k++) {
      const f = k / n;
      out.push(
        ax + (bx - ax) * f + (r() * 2 - 1) * jitter * size,
        ay + (by - ay) * f + (r() * 2 - 1) * jitter * size,
        0.5,
        t++,
      );
    }
  }
  const [lx, ly] = corners.at(-1)!;
  out.push(lx, ly, 0.5, t);
  return out;
}

const ring = (cx: number, cy: number, rx: number, ry: number, turns = 1, rot = 0): [number, number][] =>
  Array.from({ length: Math.round(72 * turns) + 1 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    const [x, y] = [Math.cos(a) * rx, Math.sin(a) * ry];
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
  });

const turn = (pts: [number, number][], a: number, cx: number, cy: number): [number, number][] =>
  pts.map(([x, y]) => [
    cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a),
    cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a),
  ]);

describe('recognize', () => {
  it('a line, with its ends where it was drawn', () => {
    const r = recognize(
      stroke([
        [0, 0],
        [300, 80],
      ]),
    )!;
    expect(r.kind).toBe('line');
    expect(r.box[2] - r.box[0]).toBeGreaterThan(280);
  });

  it('a circle and a 2:1 ellipse', () => {
    expect(recognize(stroke(ring(200, 200, 100, 100)))?.kind).toBe('ellipse');
    const e = recognize(stroke(ring(200, 200, 150, 75), 2))!;
    expect(e.kind).toBe('ellipse');
    expect((e.box[2] - e.box[0]) / (e.box[3] - e.box[1])).toBeCloseTo(2, 0);
  });

  it('a rectangle, square to the page', () => {
    const r = recognize(
      stroke(
        [
          [0, 0],
          [240, 0],
          [240, 140],
          [0, 140],
          [0, 0],
        ],
        3,
      ),
    )!;
    expect(r.kind).toBe('rect');
    expect(r.rotation).toBe(0);
    expect(Math.abs(r.box[2] - r.box[0] - 240)).toBeLessThan(12); // within the ±3 % jitter
  });

  it('a rectangle turned 30°, with the turn', () => {
    const pts = turn(
      [
        [0, 0],
        [240, 0],
        [240, 140],
        [0, 140],
        [0, 0],
      ],
      Math.PI / 6,
      120,
      70,
    );
    const r = recognize(stroke(pts, 4))!;
    expect(r.kind).toBe('rect');
    expect((r.rotation * 180) / Math.PI).toBeCloseTo(30, -1);
    expect(Math.abs(Math.max(r.box[2] - r.box[0], r.box[3] - r.box[1]) - 240)).toBeLessThan(12);
  });

  it('a triangle keeps its own corners', () => {
    const r = recognize(
      stroke(
        [
          [0, 200],
          [90, 0],
          [240, 200],
          [0, 200],
        ],
        5,
      ),
    )!;
    expect(r.kind).toBe('triangle');
    expect(r.points).toHaveLength(6);
  });

  it('a diamond', () => {
    expect(
      recognize(
        stroke(
          [
            [100, 0],
            [200, 80],
            [100, 160],
            [0, 80],
            [100, 0],
          ],
          6,
        ),
      )?.kind,
    ).toBe('diamond');
  });

  it('an arrow: a line with a short V at its end', () => {
    const tip: [number, number] = [200, 60];
    const back = Math.atan2(-60, -200);
    const barb = (d: number): [number, number] => [
      tip[0] + Math.cos(back + d) * 30,
      tip[1] + Math.sin(back + d) * 30,
    ];
    const r = recognize(stroke([[0, 0], tip, barb(0.5), tip, barb(-0.5)], 7))!;
    expect(r.kind).toBe('arrow');
    expect(r.points).toBeDefined();
    const [x0, y0, x1, y1] = r.points!;
    // pointing from the start towards the tip
    expect(x1! + r.box[0]).toBeGreaterThan(x0! + r.box[0] + 150);
    expect(y1! + r.box[1]).toBeGreaterThan(y0! + r.box[1] + 30);
  });

  it('leaves a scribble, a spiral and a handwritten e alone', () => {
    const zig: [number, number][] = Array.from({ length: 30 }, (_, i) => [(i % 2) * 200, i * 6]);
    expect(recognize(stroke(zig, 8))).toBeNull();
    const spiral: [number, number][] = Array.from({ length: 217 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2;
      const rr = 10 + (90 * i) / 216;
      return [200 + Math.cos(a) * rr, 200 + Math.sin(a) * rr];
    });
    expect(recognize(stroke(spiral, 9, 0.01))).toBeNull();
    const e: [number, number][] = [
      [0, 0],
      [100, 0],
    ];
    for (let k = 0; k <= 60; k++) {
      const a = (-k / 60) * (Math.PI * 2 * (300 / 360));
      e.push([50 + Math.cos(a) * 50, Math.sin(a) * 50]);
    }
    expect(recognize(stroke(e, 10, 0.01))).toBeNull();
  });

  it('a tiny dot is not a shape', () => {
    expect(recognize([5, 5, 0.5, 0, 5.5, 5, 0.5, 1])).toBeNull();
  });
});

describe('recognised shapes as items', () => {
  it('a turned rectangle item sits where it was drawn', () => {
    const drawn = turn(
      [
        [0, 0],
        [240, 0],
        [240, 140],
        [0, 140],
        [0, 0],
      ],
      Math.PI / 6,
      120,
      70,
    );
    const it_ = recognizedItem(recognize(stroke(drawn, 4))!, { color: '#000', width: 2, fill: 'none' }, 'p');
    const corners = itemCorners(it_);
    for (const [x, y] of drawn.slice(0, 4)) {
      const near = Math.min(...corners.map(([cx, cy]) => Math.hypot(cx - x, cy - y)));
      expect(near).toBeLessThan(16);
    }
  });
});
