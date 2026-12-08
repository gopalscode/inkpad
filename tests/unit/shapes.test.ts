import { beforeAll, describe, expect, it } from 'vitest';
import { arrowHead, placedShape, shapePaths, SHAPE_KINDS } from '../../src/items/shapes';
import { itemTouched } from '../../src/items/geometry';
import { selectByLasso } from '../../src/tools/lasso';
import { rotateAbout } from '../../src/model/matrix';
import type { ShapeData } from '../../src/items/types';
import { rect } from './fixtures';

/** A Path2D stand-in that records every point it is given. */
class RecordingPath {
  pts: number[] = [];
  moveTo(x: number, y: number) {
    this.pts.push(x, y);
  }
  lineTo(x: number, y: number) {
    this.pts.push(x, y);
  }
  closePath() {}
}

beforeAll(() => {
  globalThis.Path2D = RecordingPath as unknown as typeof Path2D;
});

describe('shape paths', () => {
  it('every kind stays inside its box, give or take the line width', () => {
    const [w, h, width] = [120, 80, 4];
    for (const shape of SHAPE_KINDS) {
      const d: ShapeData = { shape, color: '#000', width, fill: 'none' };
      const { outline, heads } = shapePaths(d, w, h);
      const pts = [
        ...(outline as unknown as RecordingPath).pts,
        ...((heads as unknown as RecordingPath)?.pts ?? []),
      ];
      expect(pts.length, shape).toBeGreaterThan(2);
      for (let i = 0; i < pts.length; i += 2) {
        expect(pts[i]!, shape).toBeGreaterThanOrEqual(-width);
        expect(pts[i]!, shape).toBeLessThanOrEqual(w + width);
        expect(pts[i + 1]!, shape).toBeGreaterThanOrEqual(-width);
        expect(pts[i + 1]!, shape).toBeLessThanOrEqual(h + width);
      }
    }
  });

  it('only arrows have heads: one for an arrow, two for a double arrow', () => {
    const heads = (shape: ShapeData['shape']) =>
      (
        shapePaths({ shape, color: '#000', width: 2, fill: 'none' }, 100, 50)
          .heads as unknown as RecordingPath | null
      )?.pts.length ?? 0;
    expect(heads('line')).toBe(0);
    expect(heads('rect')).toBe(0);
    expect(heads('arrow')).toBe(6);
    expect(heads('double-arrow')).toBe(12);
  });

  it('an arrow head points along the line, its tip at the end', () => {
    const [tx, ty, lx, ly, rx, ry] = arrowHead(0, 0, 100, 0, 2) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    expect([tx, ty]).toEqual([100, 0]);
    // the base sits behind the tip, either side of the line
    expect(lx).toBeLessThan(100);
    expect(rx).toBeLessThan(100);
    expect(Math.sign(ly)).toBe(-Math.sign(ry));
    expect(100 - lx).toBeCloseTo(10, 5); // length max(10, width·4)
    expect(100 - arrowHead(0, 0, 100, 0, 5)[2]!).toBeCloseTo(20, 5);
  });
});

describe('placing a shape', () => {
  const style = { color: '#123456', width: 3, fill: 'tint' as const };

  it('a drag spans the box between the press and the lift, whichever way it went', () => {
    const it_ = placedShape('ellipse', style, 300, 200, 100, 100, 'p1');
    expect([it_.w, it_.h]).toEqual([200, 100]);
    expect(it_.transform).toEqual([1, 0, 0, 1, 100, 100]);
    expect(it_.data).toMatchObject({ shape: 'ellipse', color: '#123456', width: 3, fill: 'tint' });
  });

  it('a line keeps its direction in its local ends', () => {
    const l = placedShape('arrow', style, 300, 100, 100, 200, 'p1');
    expect(l.data.points).toEqual([200, 0, 0, 100]);
  });

  it('a tap places a 120 × 80 shape centred on it', () => {
    const t = placedShape('rect', style, 500, 400, 500, 400, 'p1');
    expect([t.w, t.h]).toEqual([120, 80]);
    expect(t.transform).toEqual([1, 0, 0, 1, 440, 360]);
  });

  it('a tapped line is a 120-wide horizontal line', () => {
    const t = placedShape('line', style, 500, 400, 500, 400, 'p1');
    expect(t.data.points).toEqual([0, 0, 120, 0]);
    expect(t.h).toBeGreaterThan(0);
  });
});

describe('rotated items under the lasso and the eraser', () => {
  // a 100 × 50 box turned 90° about its centre (50, 25) covers x 25..75, y -25..75
  const turned = () => rect('r', rotateAbout(Math.PI / 2, 50, 25));

  it('the eraser hits the turned outline, not where the unturned edge was', () => {
    expect(itemTouched(turned(), [25, 0, 25, 0], 2)).toBe(true); // turned left edge
    expect(itemTouched(turned(), [0, 10, 0, 10], 2)).toBe(false); // old left edge, now empty
  });

  it('a lasso around the turned box takes it; one around where it used to be does not', () => {
    expect(selectByLasso([turned()], [15, -35, 85, -35, 85, 85, 15, 85])).toEqual(['r']);
    expect(selectByLasso([turned()], [-10, 5, 110, 5, 110, 45, -10, 45])).toEqual([]);
  });
});
