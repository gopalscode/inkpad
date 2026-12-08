import type { Sample } from './router';

export interface HoldOptions {
  holdMs?: number;
  /** CSS px of travel still counted as holding still. */
  slopPx?: number;
  /**
   * false (default): only a hold right where the pen went down counts, and any larger movement
   * disarms it until the next contact (the Pencil ring). true: the timer restarts from wherever the
   * pen stops (hold-to-straighten).
   */
  anywhere?: boolean;
  now?: () => number;
}

/** Pure, clock-injected "pen held still" detector. The caller polls due() from one timer. */
export class HoldDetector {
  readonly holdMs: number;
  private readonly slop: number;
  private readonly anywhere: boolean;
  private readonly now: () => number;
  private anchor: { x: number; y: number } | null = null;
  private since = 0;
  private armed = false;
  private fired = false;

  constructor(opts: HoldOptions = {}) {
    this.holdMs = opts.holdMs ?? 450;
    this.slop = opts.slopPx ?? 6;
    this.anywhere = opts.anywhere ?? false;
    this.now = opts.now ?? (() => performance.now());
  }

  down(s: Sample): void {
    this.anchor = { x: s.x, y: s.y };
    this.since = this.now();
    this.armed = true;
    this.fired = false;
  }

  move(s: Sample): void {
    if (!this.armed || !this.anchor) return;
    if (Math.hypot(s.x - this.anchor.x, s.y - this.anchor.y) <= this.slop) return;
    if (!this.anywhere) {
      this.armed = false;
      return;
    }
    this.anchor = { x: s.x, y: s.y };
    this.since = this.now();
  }

  up(): void {
    this.armed = false;
    this.anchor = null;
  }

  /** Milliseconds until a hold would be due (0 when due now). */
  remaining(): number {
    return Math.max(0, this.holdMs - (this.now() - this.since));
  }

  due(): boolean {
    return this.armed && !this.fired && this.remaining() === 0;
  }

  /** Marks the hold as handled; true only the first time it is due during a contact. */
  fire(): boolean {
    if (!this.due()) return false;
    this.fired = true;
    return true;
  }
}

/**
 * Which ring slot a point offset (dx, dy) from the ring's centre points at. Slot 0 is at 12 o'clock
 * and slots go clockwise (screen y grows down). Within innerR is the centre button; beyond outerR
 * is nothing.
 */
export function ringSlotAt(
  dx: number,
  dy: number,
  count: number,
  innerR: number,
  outerR: number,
): number | 'centre' | null {
  const r = Math.hypot(dx, dy);
  if (r < innerR) return 'centre';
  if (r > outerR) return null;
  const turn = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
  return Math.round(turn * count) % count;
}
