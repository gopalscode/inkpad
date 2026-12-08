import { POINT_STRIDE, type BBox, type ID, type Stroke } from '../model/types';

/** Even-odd ray cast. polygon is flat x, y pairs in page units. */
export function pointInPolygon(x: number, y: number, polygon: number[]): boolean {
  let inside = false;
  const n = polygon.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i * 2]!;
    const yi = polygon[i * 2 + 1]!;
    const xj = polygon[j * 2]!;
    const yj = polygon[j * 2 + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A stroke is selected when at least half of its points fall inside the lasso. */
export function selectByLasso(strokes: Iterable<Stroke>, polygon: number[]): ID[] {
  const out: ID[] = [];
  if (polygon.length < 6) return out;
  for (const s of strokes) {
    let inside = 0;
    const n = s.points.length / POINT_STRIDE;
    for (let i = 0; i < s.points.length; i += POINT_STRIDE)
      if (pointInPolygon(s.points[i]!, s.points[i + 1]!, polygon)) inside++;
    if (n > 0 && inside * 2 >= n) out.push(s.id);
  }
  return out;
}

/** The rectangle between two corners, as a lasso polygon. */
export function rectPolygon(x0: number, y0: number, x1: number, y1: number): number[] {
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [t, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  return [l, t, r, t, r, b, l, b];
}

export function selectionBBox(strokes: Iterable<Stroke>): BBox {
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes) {
    b[0] = Math.min(b[0], s.bbox[0]);
    b[1] = Math.min(b[1], s.bbox[1]);
    b[2] = Math.max(b[2], s.bbox[2]);
    b[3] = Math.max(b[3], s.bbox[3]);
  }
  return b;
}
