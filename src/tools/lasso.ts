import { POINT_STRIDE, type BBox, type ID } from '../model/types';
import { isItem, type Element } from '../items/types';
import { itemInPolygon } from '../items/geometry';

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

const BANDS = 64;

/**
 * Even-odd ray casting against a polygon whose edges are bucketed into horizontal bands, so each
 * test only visits the few edges at the point's height. Same answers as pointInPolygon.
 */
export class PolygonTester {
  readonly box: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  private bands: number[][] = Array.from({ length: BANDS }, () => []);
  private bandH: number;

  constructor(private polygon: number[]) {
    const n = polygon.length / 2;
    for (let i = 0; i < n; i++) {
      this.box[0] = Math.min(this.box[0], polygon[i * 2]!);
      this.box[1] = Math.min(this.box[1], polygon[i * 2 + 1]!);
      this.box[2] = Math.max(this.box[2], polygon[i * 2]!);
      this.box[3] = Math.max(this.box[3], polygon[i * 2 + 1]!);
    }
    this.bandH = (this.box[3] - this.box[1]) / BANDS || 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const y0 = Math.min(polygon[i * 2 + 1]!, polygon[j * 2 + 1]!);
      const y1 = Math.max(polygon[i * 2 + 1]!, polygon[j * 2 + 1]!);
      for (let b = this.band(y0); b <= this.band(y1); b++) this.bands[b]!.push(i, j);
    }
  }

  private band(y: number): number {
    return Math.min(BANDS - 1, Math.max(0, Math.floor((y - this.box[1]) / this.bandH)));
  }

  contains(x: number, y: number): boolean {
    if (x < this.box[0] || x > this.box[2] || y < this.box[1] || y > this.box[3]) return false;
    const p = this.polygon;
    const edges = this.bands[this.band(y)]!;
    let inside = false;
    for (let k = 0; k < edges.length; k += 2) {
      const i = edges[k]!;
      const j = edges[k + 1]!;
      const xi = p[i * 2]!;
      const yi = p[i * 2 + 1]!;
      const xj = p[j * 2]!;
      const yj = p[j * 2 + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
}

/**
 * A stroke is selected when at least half of its points fall inside the lasso; an item when most of
 * its box does (3 of its 4 corners and centre).
 */
export function selectByLasso(strokes: Iterable<Element>, polygon: number[]): ID[] {
  const out: ID[] = [];
  if (polygon.length < 6) return out;
  const tester = new PolygonTester(polygon);
  const [l, t, r, b] = tester.box;
  for (const s of strokes) {
    if (s.bbox[2] < l || s.bbox[0] > r || s.bbox[3] < t || s.bbox[1] > b) continue;
    if (isItem(s)) {
      if (itemInPolygon(s, (x, y) => tester.contains(x, y))) out.push(s.id);
      continue;
    }
    const n = s.points.length / POINT_STRIDE;
    let inside = 0;
    let seen = 0;
    for (let i = 0; i < s.points.length; i += POINT_STRIDE) {
      if (tester.contains(s.points[i]!, s.points[i + 1]!)) inside++;
      seen++;
      // stop as soon as the vote is decided either way
      if (inside * 2 >= n || (inside + n - seen) * 2 < n) break;
    }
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

export function selectionBBox(strokes: Iterable<{ bbox: BBox }>): BBox {
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes) {
    b[0] = Math.min(b[0], s.bbox[0]);
    b[1] = Math.min(b[1], s.bbox[1]);
    b[2] = Math.max(b[2], s.bbox[2]);
    b[3] = Math.max(b[3], s.bbox[3]);
  }
  return b;
}
