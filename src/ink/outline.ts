import { getStroke } from 'perfect-freehand';
import { POINT_STRIDE, type ID, type Stroke } from '../model/types';
import { toFreehandOptions } from './pens';

export function strokeOutline(stroke: Stroke, last = true): number[][] {
  const pts: number[][] = [];
  const src = stroke.points;
  for (let i = 0; i < src.length; i += POINT_STRIDE) pts.push([src[i]!, src[i + 1]!, src[i + 2]!]);
  return getStroke(pts, toFreehandOptions(stroke.pen, stroke.size, last));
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
