import { getStroke } from 'perfect-freehand';
import { POINT_STRIDE, strokeBBox, type BBox, type ID, type Stroke } from '../model/types';
import { highlighterOptions, toFreehandOptions } from './pens';

export function strokeOutline(stroke: Stroke, last = true): number[][] {
  const pts: number[][] = [];
  const src = stroke.points;
  for (let i = 0; i < src.length; i += POINT_STRIDE) pts.push([src[i]!, src[i + 1]!, src[i + 2]!]);
  if (stroke.tool === 'highlighter') {
    for (const p of pts) p[2] = 0.5;
    return getStroke(pts, highlighterOptions(stroke.size, last));
  }
  const opts = toFreehandOptions(stroke.pen, stroke.size, last);
  if (pts.length <= 2) {
    // a tap: tapers would shrink it to nothing, so draw a round dot at full size
    opts.start = { taper: 0, cap: true };
    opts.end = { taper: 0, cap: true };
  }
  return getStroke(pts, opts);
}

/** Bounds of the rendered ink (outline points plus a pixel of anti-aliasing), in page units. */
export function inkBBox(stroke: Stroke): BBox {
  const o = cachedOutline(stroke);
  if (o.length === 0) return strokeBBox(stroke.points, stroke.size);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of o) {
    if (x! < x0) x0 = x!;
    if (y! < y0) y0 = y!;
    if (x! > x1) x1 = x!;
    if (y! > y1) y1 = y!;
  }
  return [x0 - 1, y0 - 1, x1 + 1, y1 + 1];
}

const CACHE_LIMIT = 5000;
const outlineCache = new Map<ID, number[][]>();
const pathCache = new Map<ID, Path2D>();

function touch<T>(cache: Map<ID, T>, id: ID, make: () => T): T {
  let v = cache.get(id);
  if (v !== undefined) {
    cache.delete(id);
    cache.set(id, v);
    return v;
  }
  v = make();
  cache.set(id, v);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return v;
}

/** Strokes are immutable once committed, so the outline is cached by id (LRU). */
export function cachedOutline(stroke: Stroke): number[][] {
  return touch(outlineCache, stroke.id, () => strokeOutline(stroke));
}

export function outlineToPath(outline: number[][]): Path2D {
  const path = new Path2D();
  if (outline.length < 2) return path;
  // quadratic midpoints for a smooth closed outline
  const [x0, y0] = outline[0]!;
  path.moveTo(x0!, y0!);
  for (let i = 1; i < outline.length; i++) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[(i + 1) % outline.length]!;
    path.quadraticCurveTo(ax!, ay!, (ax! + bx!) / 2, (ay! + by!) / 2);
  }
  path.closePath();
  return path;
}

export function outlinePath(stroke: Stroke): Path2D {
  return touch(pathCache, stroke.id, () => outlineToPath(cachedOutline(stroke)));
}

export function dropOutline(id: ID): void {
  outlineCache.delete(id);
  pathCache.delete(id);
}

/** An outline moved by (dx, dy): a moved stroke's outline without running perfect-freehand again. */
export function translateOutline(outline: number[][], dx: number, dy: number): number[][] {
  return outline.map(([x, y]) => [x! + dx, y! + dy]);
}

/** Put a known outline in the cache, for a stroke whose shape is already known. */
export function seedOutline(id: ID, outline: number[][]): void {
  pathCache.delete(id);
  outlineCache.delete(id);
  touch(outlineCache, id, () => outline);
}
