import { ulid } from '../model/ulid';
import { POINT_STRIDE, strokeBBox, type Command, type ID, type Stroke } from '../model/types';

/** Eraser size is a screen-px diameter; geometry works in page units. */
export const eraserRadius = (screenDiameter: number, zoom: number): number => screenDiameter / 2 / zoom;

function distPointSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Distance from a point to the eraser path (a polyline of x,y pairs; one pair = a tap). */
function distToPath(px: number, py: number, path: number[]): number {
  if (path.length === 2) return Math.hypot(px - path[0]!, py - path[1]!);
  let d = Infinity;
  for (let i = 0; i + 3 < path.length; i += 2) {
    d = Math.min(d, distPointSeg(px, py, path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!));
  }
  return d;
}

/**
 * Resample a stroke so consecutive points are at most `step` apart, so point-level erasing
 * can't skip over a thin eraser crossing a long segment.
 */
function densify(points: Float32Array, step: number): number[] {
  const out: number[] = [];
  const n = points.length / POINT_STRIDE;
  for (let i = 0; i < n; i++) {
    const o = i * POINT_STRIDE;
    if (i > 0) {
      const p = o - POINT_STRIDE;
      const len = Math.hypot(points[o]! - points[p]!, points[o + 1]! - points[p + 1]!);
      const k = Math.ceil(len / step);
      for (let j = 1; j < k; j++) {
        const f = j / k;
        for (let c = 0; c < POINT_STRIDE; c++)
          out.push(points[p + c]! + (points[o + c]! - points[p + c]!) * f);
      }
    }
    for (let c = 0; c < POINT_STRIDE; c++) out.push(points[o + c]!);
  }
  return out;
}

function touches(s: Stroke, path: number[], radius: number): boolean {
  const reach = radius + s.size / 2;
  const pts = s.points;
  const n = pts.length / POINT_STRIDE;
  if (n === 1) return distToPath(pts[0]!, pts[1]!, path) <= reach;
  // test each eraser sample against the stroke's segments, and each stroke point against the path
  for (let i = 0; i + 1 < path.length; i += 2) {
    for (let k = 0; k + 1 < n; k++) {
      const a = k * POINT_STRIDE;
      const b = a + POINT_STRIDE;
      if (distPointSeg(path[i]!, path[i + 1]!, pts[a]!, pts[a + 1]!, pts[b]!, pts[b + 1]!) <= reach)
        return true;
    }
  }
  for (let k = 0; k < n; k++) if (distToPath(pts[k * 4]!, pts[k * 4 + 1]!, path) <= reach) return true;
  return false;
}

/** Whole-stroke eraser: ids of strokes the eraser path touches. */
export function eraseHits(strokes: Stroke[], path: number[], radius: number): ID[] {
  return strokes.filter((s) => touches(s, path, radius)).map((s) => s.id);
}

/**
 * Partial eraser: cut away the parts of a stroke within `radius` (+ half the stroke width) of the
 * eraser path. Returns [stroke] unchanged when untouched, [] when fully erased, else fragments with
 * new ids. Fragments always have at least 2 points.
 */
export function splitStroke(stroke: Stroke, path: number[], radius: number): Stroke[] {
  if (!touches(stroke, path, radius)) return [stroke];
  const reach = radius + stroke.size / 2;
  const pts = densify(stroke.points, Math.max(radius / 2, 0.5));
  const runs: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i < pts.length; i += POINT_STRIDE) {
    if (distToPath(pts[i]!, pts[i + 1]!, path) <= reach) {
      if (run.length) runs.push(run);
      run = [];
    } else for (let c = 0; c < POINT_STRIDE; c++) run.push(pts[i + c]!);
  }
  if (run.length) runs.push(run);
  return runs
    .filter((r) => r.length >= POINT_STRIDE * 2)
    .map((r) => {
      const points = new Float32Array(r);
      return { ...stroke, id: ulid(), points, bbox: strokeBBox(points, stroke.size * 1.5) };
    });
}

export interface EraseDelta {
  removed: Stroke[];
  added: Stroke[];
}

/**
 * One eraser gesture. Each step erases along a new piece of path against the strokes shown near it
 * and says what to hide and show. Fragments made during the gesture can be erased again; the final
 * command names only the strokes that existed before (removed) and the fragments that survive
 * (added), so undo is one step that restores the originals.
 */
export class EraseSession {
  private originals = new Map<ID, Stroke>();
  private own = new Map<ID, Stroke>();
  private done = false;

  constructor(
    private mode: 'stroke' | 'partial',
    private radius: number,
  ) {}

  step(path: number[], candidates: Stroke[]): EraseDelta {
    const delta: EraseDelta = { removed: [], added: [] };
    if (this.done) return delta;
    for (const s of candidates) {
      const pieces =
        this.mode === 'stroke'
          ? eraseHits([s], path, this.radius).length
            ? []
            : [s]
          : splitStroke(s, path, this.radius);
      if (pieces.length === 1 && pieces[0] === s) continue;
      delta.removed.push(s);
      if (this.own.has(s.id)) this.own.delete(s.id);
      else this.originals.set(s.id, s);
      for (const p of pieces) {
        this.own.set(p.id, p);
        delta.added.push(p);
      }
    }
    return delta;
  }

  /** The undoable command for the whole gesture, or null when nothing was erased. */
  finish(): Command | null {
    if (this.done) return null;
    this.done = true;
    if (this.originals.size === 0) return null;
    return { type: 'replace', removed: [...this.originals.values()], added: [...this.own.values()] };
  }

  /** Abandon the gesture; the delta puts the page back as it was. */
  cancel(): EraseDelta {
    this.done = true;
    return { removed: [...this.own.values()], added: [...this.originals.values()] };
  }
}
