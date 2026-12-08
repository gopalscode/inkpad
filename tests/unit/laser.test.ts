import { describe, expect, it } from 'vitest';
import { FADE_MS, VanishingInk } from '../../src/tools/laser';

const pts = [0, 0, 0.5, 0, 10, 0, 0.5, 10];

describe('VanishingInk', () => {
  it('strokes in one burst stay fully visible until the delay after the last one, then fade together', () => {
    const v = new VanishingInk(2000);
    v.add(pts, 0);
    v.add(pts, 1500); // within the delay: same burst
    expect(v.strokesAt(3400).map((s) => s.alpha)).toEqual([1, 1]);
    const mid = v.strokesAt(3500 + FADE_MS / 2).map((s) => s.alpha);
    expect(mid[0]).toBeCloseTo(0.5);
    expect(mid[1]).toBeCloseTo(0.5);
    expect(v.strokesAt(3500 + FADE_MS)).toEqual([]);
    expect(v.idle(3500 + FADE_MS)).toBe(true);
  });

  it('a stroke drawn after the previous burst started fading starts a new burst', () => {
    const v = new VanishingInk(1000);
    v.add(pts, 0);
    v.add(pts, 1200); // first burst is fading (began at 1000)
    const [a, b] = v.strokesAt(1300);
    expect(a!.alpha).toBeLessThan(1);
    expect(b!.alpha).toBe(1);
  });

  it('a stroke in progress keeps the burst from fading', () => {
    const v = new VanishingInk(1000);
    v.add(pts, 0);
    for (let t = 200; t <= 5000; t += 200) v.hold(t); // the editor reports a held pen every frame
    expect(v.strokesAt(5000)[0]!.alpha).toBe(1);
  });
});
