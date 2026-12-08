export type GestureEvent =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'fit' }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'pinch'; cx: number; cy: number; factor: number }
  /** One finger, quick and still: client point where it went down. */
  | { type: 'tap'; x: number; y: number }
  /** Two fingers moving: both before and after (client px); start is the first frame of this pair. */
  | { type: 'two'; start: boolean; prev: Pair; next: Pair };

type Pair = [[number, number], [number, number]];

const TAP_MS = 250;
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;

interface Finger {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

/** Pure multi-touch recogniser: taps (1 = tap, 2 = undo, 3 = redo, double 2 = fit), pan and pinch. */
export class GestureRecognizer {
  private fingers = new Map<number, Finger>();
  private startT = 0;
  private maxCount = 0;
  private moved = false;
  private last: { cx: number; cy: number; dist: number; count: number } | null = null;
  /** The two fingers' positions at the last frame, and whether a frame has been sent for them yet. */
  private pair: Pair | null = null;
  private pairStarted = false;
  private lastTwoTapT = -Infinity;
  /** Where the first finger of the sequence went down. */
  private origin = { x: 0, y: 0 };

  down(id: number, x: number, y: number, t: number): void {
    if (this.fingers.size === 0) {
      this.startT = t;
      this.maxCount = 0;
      this.moved = false;
      this.origin = { x, y };
    }
    this.fingers.set(id, { x, y, sx: x, sy: y });
    this.maxCount = Math.max(this.maxCount, this.fingers.size);
    this.rebase();
  }

  /** Movement is measured from here; reset whenever the finger set changes. */
  private rebase(): void {
    this.last = this.fingers.size >= 2 ? this.measure() : null;
    this.pair = this.fingers.size === 2 ? this.positions() : null;
    this.pairStarted = false;
  }

  private positions(): Pair {
    const [a, b] = [...this.fingers.values()];
    return [
      [a!.x, a!.y],
      [b!.x, b!.y],
    ];
  }

  move(id: number, x: number, y: number, _t: number): GestureEvent[] {
    const f = this.fingers.get(id);
    if (!f) return [];
    f.x = x;
    f.y = y;
    if (Math.hypot(x - f.sx, y - f.sy) > TAP_SLOP_PX) this.moved = true;
    if (this.fingers.size < 2 || !this.moved) return [];
    const now = this.measure();
    const prev = this.last;
    this.last = now;
    if (!prev || prev.count !== now.count) return [];
    const out: GestureEvent[] = [];
    if (this.pair) {
      const next = this.positions();
      out.push({ type: 'two', start: !this.pairStarted, prev: this.pair, next });
      this.pair = next;
      this.pairStarted = true;
    }
    const dx = now.cx - prev.cx;
    const dy = now.cy - prev.cy;
    if (dx || dy) out.push({ type: 'pan', dx, dy });
    if (prev.dist > 0 && now.dist !== prev.dist) {
      out.push({ type: 'pinch', cx: now.cx, cy: now.cy, factor: now.dist / prev.dist });
    }
    return out;
  }

  up(id: number, t: number): GestureEvent[] {
    if (!this.fingers.delete(id)) return [];
    this.rebase();
    if (this.fingers.size > 0) return [];
    if (this.moved || t - this.startT > TAP_MS) return [];
    if (this.maxCount === 3) return [{ type: 'redo' }];
    if (this.maxCount === 2) {
      // The first tap already undid one step; the editor reverts it when fit follows quickly.
      if (t - this.lastTwoTapT <= DOUBLE_TAP_MS) {
        this.lastTwoTapT = -Infinity;
        return [{ type: 'fit' }];
      }
      this.lastTwoTapT = t;
      return [{ type: 'undo' }];
    }
    return [{ type: 'tap', ...this.origin }];
  }

  cancel(id: number): void {
    if (this.fingers.delete(id)) {
      this.moved = true; // a cancelled sequence is never a tap
      this.rebase();
    }
  }

  ids(): number[] {
    return [...this.fingers.keys()];
  }

  get active(): number {
    return this.fingers.size;
  }

  private measure() {
    let cx = 0;
    let cy = 0;
    for (const f of this.fingers.values()) {
      cx += f.x;
      cy += f.y;
    }
    cx /= this.fingers.size;
    cy /= this.fingers.size;
    let dist = 0;
    for (const f of this.fingers.values()) dist += Math.hypot(f.x - cx, f.y - cy);
    return { cx, cy, dist: dist / this.fingers.size, count: this.fingers.size };
  }
}
