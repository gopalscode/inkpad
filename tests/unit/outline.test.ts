import { describe, expect, it } from 'vitest';
import { cachedOutline, inkBBox, seedOutline, strokeOutline, translateOutline } from '../../src/ink/outline';
import { PEN_PRESETS } from '../../src/ink/pens';
import { strokeBBox, type PenKind, type Stroke } from '../../src/model/types';

/** Horizontal 100-unit stroke along y = 0 with pressure ramping 0.1 -> 1.0. */
function ramp(pen: PenKind, n = 101, id = `r-${pen}`): Stroke {
  const points = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 1 : i / (n - 1);
    points.set([f * 100, 0, 0.1 + 0.9 * f, i * 8], i * 4);
  }
  const size = PEN_PRESETS[pen].sizes[3];
  return {
    id,
    pageId: 'p',
    tool: 'pen',
    pen,
    color: '#000',
    size,
    opacity: 1,
    points,
    bbox: strokeBBox(points, size),
    z: 1,
    createdAt: 0,
  };
}

/** Full outline height for outline points whose x lies in [x0, x1]. */
function widthBetween(outline: number[][], x0: number, x1: number): number {
  let max = 0;
  for (const [x, y] of outline) if (x! >= x0 && x! <= x1) max = Math.max(max, Math.abs(y!));
  return max * 2;
}

describe('strokeOutline', () => {
  it('fountain width grows more than 2x with pressure', () => {
    const o = strokeOutline(ramp('fountain'));
    expect(widthBetween(o, 75, 85) / widthBetween(o, 15, 25)).toBeGreaterThan(2);
  });

  it('ballpoint width varies less than 1.5x', () => {
    const o = strokeOutline(ramp('ballpoint'));
    const r = widthBetween(o, 75, 85) / widthBetween(o, 15, 25);
    expect(r).toBeGreaterThan(1);
    expect(r).toBeLessThan(1.5);
  });

  it('mono width is constant within 5%', () => {
    const o = strokeOutline(ramp('mono'));
    const r = widthBetween(o, 75, 85) / widthBetween(o, 15, 25);
    expect(Math.abs(r - 1)).toBeLessThan(0.05);
  });

  it('a single-point stroke still produces a visible dot', () => {
    const o = strokeOutline(ramp('ballpoint', 1, 'dot'));
    expect(o.length).toBeGreaterThan(3);
    const xs = o.map((p) => p[0]!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1);
  });
});

describe('cachedOutline', () => {
  it('returns the same outline object for the same stroke id', () => {
    const s = ramp('brush');
    expect(cachedOutline(s)).toBe(cachedOutline(s));
  });
});

describe('PEN_PRESETS', () => {
  it('has five increasing sizes for every pen', () => {
    for (const p of Object.values(PEN_PRESETS)) {
      expect(p.sizes).toHaveLength(5);
      expect([...p.sizes].sort((a, b) => a - b)).toEqual(p.sizes);
    }
  });
});

describe('inkBBox', () => {
  it('contains every outline point, even at full pressure on the widest pens', () => {
    for (const pen of ['ballpoint', 'fountain', 'brush', 'mono'] as const) {
      const s = ramp(pen, 101, `bb-${pen}`);
      const b = inkBBox(s);
      for (const [x, y] of strokeOutline(s)) {
        expect(x).toBeGreaterThanOrEqual(b[0]);
        expect(y).toBeGreaterThanOrEqual(b[1]);
        expect(x).toBeLessThanOrEqual(b[2]);
        expect(y).toBeLessThanOrEqual(b[3]);
      }
    }
  });

  it('contains a dot', () => {
    const s = ramp('ballpoint', 1, 'bb-dot');
    const b = inkBBox(s);
    for (const [x, y] of strokeOutline(s)) {
      expect(x! >= b[0] && x! <= b[2] && y! >= b[1] && y! <= b[3]).toBe(true);
    }
  });
});

describe('brush dot', () => {
  it('a one-point brush stroke is a dot about as wide as the brush', () => {
    const s = ramp('brush', 1, 'brush-dot');
    const xs = strokeOutline(s).map((p) => p[0]!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(s.size * 0.5);
  });
});

describe('highlighter outline', () => {
  // built from a pressure pen: the highlighter look must come from tool, not pen
  const hl = () => ({ ...ramp('fountain', 101, 'hl-flat'), tool: 'highlighter' as const, size: 16 });

  it('is flat: the same width at light and full pressure', () => {
    const o = strokeOutline(hl());
    // a flat line's outline has a point only every ~10 units, so measure over a wider window
    const widthNear = (x: number) => {
      const ys = o.filter(([px]) => Math.abs(px! - x) < 8).map(([, y]) => y!);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(widthNear(20)).toBeCloseTo(16, 0);
    expect(widthNear(80)).toBeCloseTo(16, 0);
  });

  it('has flat chisel ends instead of round caps', () => {
    const xs = strokeOutline(hl()).map(([x]) => x!);
    expect(Math.min(...xs)).toBeGreaterThan(-2);
    expect(Math.max(...xs)).toBeLessThan(102);
  });
});

describe('translateOutline', () => {
  it('matches the outline computed from scratch after a move', () => {
    const s = ramp('fountain');
    const moved = {
      ...s,
      id: 'moved',
      points: s.points.map((v, i) => (i % 4 === 0 ? v + 37.5 : i % 4 === 1 ? v - 12 : v)),
    };
    const fresh = strokeOutline(moved);
    const shifted = translateOutline(strokeOutline(s), 37.5, -12);
    expect(shifted.length).toBe(fresh.length);
    shifted.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(fresh[i]![0]!, 2);
      expect(y).toBeCloseTo(fresh[i]![1]!, 2);
    });
  });

  it('seedOutline makes the cache return a given outline without recomputing', () => {
    const s = ramp('mono', 11, 'seeded');
    const o = [
      [1, 2],
      [3, 4],
      [5, 6],
    ];
    seedOutline(s.id, o);
    expect(cachedOutline(s)).toBe(o);
  });
});
