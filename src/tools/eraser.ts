import { ulid } from '../model/ulid';
import { POINT_STRIDE, strokeBBox, type Command, type ID, type Stroke } from '../model/types';
import { isItem, type Element } from '../items/types';
import { itemTouched } from '../items/geometry';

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
  const pts = stroke.points;
  const n = pts.length / POINT_STRIDE;
  const step = Math.max(radius / 2, 0.5);
  const lerp = (a: number, b: number, f: number) => {
    const out: number[] = [];
    for (let c = 0; c < POINT_STRIDE; c++) out.push(pts[a + c]! + (pts[b + c]! - pts[a + c]!) * f);
    return out;
  };
  const outside = (q: number[]) => distToPath(q[0]!, q[1]!, path) > reach;
  /** The point just outside the eraser between fraction fOut (outside) and fIn (inside) of a→b. */
  const boundary = (a: number, b: number, fOut: number, fIn: number) => {
    for (let i = 0; i < 16; i++) {
      const mid = (fOut + fIn) / 2;
      if (outside(lerp(a, b, mid))) fOut = mid;
      else fIn = mid;
    }
    return lerp(a, b, fOut);
  };

  // Original points survive untouched; only the cut ends are new, so the kept ink keeps its shape.
  const runs: number[][] = [];
  let run: number[] = [];
  let prevOut = outside(lerp(0, 0, 0));
  if (prevOut) run.push(...lerp(0, 0, 0));
  for (let k = 1; k < n; k++) {
    const a = (k - 1) * POINT_STRIDE;
    const b = k * POINT_STRIDE;
    const len = Math.hypot(pts[b]! - pts[a]!, pts[b + 1]! - pts[a + 1]!);
    const m = Math.max(1, Math.ceil(len / step));
    for (let j = 1; j <= m; j++) {
      const qOut = outside(lerp(a, b, j / m));
      if (prevOut && !qOut) {
        run.push(...boundary(a, b, (j - 1) / m, j / m)); // entering the eraser: close the run
        runs.push(run);
        run = [];
      } else if (!prevOut && qOut) {
        // leaving the eraser: start a run at the cut (the vertex itself is added below)
        run.push(...boundary(a, b, j / m, (j - 1) / m));
      }
      prevOut = qOut;
    }
    if (prevOut) run.push(...lerp(b, b, 0));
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
  removed: Element[];
  added: Element[];
}

/**
 * One eraser gesture. Each step erases along a new piece of path against the strokes shown near it
 * and says what to hide and show. Fragments made during the gesture can be erased again; the final
 * command names only the strokes that existed before (removed) and the fragments that survive
 * (added), so undo is one step that restores the originals.
 */
export class EraseSession {
  private originals = new Map<ID, Element>();
  private own = new Map<ID, Element>();
  private done = false;

  constructor(
    private mode: 'stroke' | 'partial',
    private radius: number,
  ) {}

  step(path: number[], candidates: Element[]): EraseDelta {
    const delta: EraseDelta = { removed: [], added: [] };
    if (this.done) return delta;
    for (const s of candidates) {
      // items are never cut: a touch removes the whole box, whatever the mode
      const pieces: Element[] = isItem(s)
        ? itemTouched(s, path, this.radius)
          ? []
          : [s]
        : this.mode === 'stroke'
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
