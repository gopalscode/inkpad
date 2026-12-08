/** How long a burst of laser strokes takes to fade out once its delay has passed. */
export const FADE_MS = 400;

interface Burst {
  strokes: number[][];
  /** When the last stroke of the burst ended (or the pen was last seen down). */
  lastEnd: number;
}

/**
 * Laser ink for presenting: never saved, never in history. Strokes drawn close together form a
 * burst that stays fully visible until delayMs after the last one, then fades out as one.
 * Pure and clock-driven: every method takes the current time in ms.
 */
export class VanishingInk {
  private bursts: Burst[] = [];

  constructor(private delayMs: number) {}

  setDelay(ms: number): void {
    this.delayMs = ms;
  }

  private current(t: number): Burst | null {
    const b = this.bursts.at(-1);
    return b && t < b.lastEnd + this.delayMs ? b : null;
  }

  /** A laser stroke ended at time t (points: x, y, p, t stride, page units). */
  add(points: number[], t: number): void {
    const b = this.current(t);
    if (b) {
      b.strokes.push(points);
      b.lastEnd = Math.max(b.lastEnd, t);
    } else this.bursts.push({ strokes: [points], lastEnd: t });
  }

  /** The pen is still down at time t: the current burst must not start fading. */
  hold(t: number): void {
    const b = this.current(t);
    if (b) b.lastEnd = Math.max(b.lastEnd, t);
  }

  strokesAt(t: number): { points: number[]; alpha: number }[] {
    this.bursts = this.bursts.filter((b) => t < b.lastEnd + this.delayMs + FADE_MS);
    const out: { points: number[]; alpha: number }[] = [];
    for (const b of this.bursts) {
      const since = t - (b.lastEnd + this.delayMs);
      const alpha = since <= 0 ? 1 : 1 - since / FADE_MS;
      for (const points of b.strokes) out.push({ points, alpha });
    }
    return out;
  }

  idle(t: number): boolean {
    return this.strokesAt(t).length === 0;
  }
}
