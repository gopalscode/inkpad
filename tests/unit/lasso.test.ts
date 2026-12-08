import { describe, expect, it } from 'vitest';
import { pointInPolygon, rectPolygon, selectByLasso, selectionBBox } from '../../src/tools/lasso';
import { strokeBBox, type Stroke } from '../../src/model/types';

function hline(id: string, x0: number, x1: number, y: number): Stroke {
  const n = 11;
  const points = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) points.set([x0 + ((x1 - x0) * i) / (n - 1), y, 0.5, i], i * 4);
  return {
    id,
    pageId: 'p',
    tool: 'pen',
    pen: 'ballpoint',
    color: '#000',
    size: 2,
    opacity: 1,
    points,
    bbox: strokeBBox(points, 2),
    z: 1,
    createdAt: 0,
  };
}

const square = [0, 0, 100, 0, 100, 100, 0, 100];

describe('lasso', () => {
  it('pointInPolygon works for a concave shape', () => {
    const u = [0, 0, 30, 0, 30, 100, 70, 100, 70, 0, 100, 0, 100, 120, 0, 120];
    expect(pointInPolygon(15, 50, u)).toBe(true);
    expect(pointInPolygon(50, 50, u)).toBe(false);
    expect(pointInPolygon(50, 110, u)).toBe(true);
  });

  it('selects a stroke when at least half of its points are inside', () => {
    const inside = hline('in', 10, 90, 50);
    const half = hline('half', 45, 145, 60); // 6 of 11 inside
    const mostlyOut = hline('out', 75, 175, 70); // 3 of 11 inside
    expect(selectByLasso([inside, half, mostlyOut], square).sort()).toEqual(['half', 'in']);
  });

  it('rectPolygon turns two corners in any order into a lasso polygon', () => {
    expect(rectPolygon(100, 100, 0, 0)).toEqual([0, 0, 100, 0, 100, 100, 0, 100]);
  });

  it('selectionBBox covers every selected stroke', () => {
    expect(selectionBBox([hline('a', 0, 10, 0), hline('b', 50, 60, 40)])).toEqual([-1, -1, 61, 41]);
  });
});
