import { describe, expect, it } from 'vitest';
import { pointInPolygon, selectByLasso } from '../../src/tools/lasso';
import { strokeBBox, type Stroke } from '../../src/model/types';

/** A wobbly freeform lasso of n vertices around (500, 500). */
function blob(n: number, r = 400): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 + 0.15 * Math.sin(a * 7));
    out.push(500 + Math.cos(a) * rr, 500 + Math.sin(a) * rr);
  }
  return out;
}

function page(count: number, pts: number): Stroke[] {
  const strokes: Stroke[] = [];
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < count; k++) {
    const x0 = rnd() * 1000;
    const y0 = rnd() * 1000;
    const points = new Float32Array(pts * 4);
    for (let i = 0; i < pts; i++) points.set([x0 + i * 0.5, y0 + Math.sin(i / 5) * 4, 0.5, i], i * 4);
    strokes.push({
      id: `s${k}`,
      pageId: 'p',
      tool: 'pen',
      pen: 'ballpoint',
      color: '#000',
      size: 2,
      opacity: 1,
      points,
      bbox: strokeBBox(points, 2),
      z: k,
      createdAt: 0,
    });
  }
  return strokes;
}

describe('selectByLasso at scale', () => {
  it('matches the plain ray cast for every point', () => {
    const poly = blob(500);
    const strokes = page(300, 40);
    const naive = strokes
      .filter((s) => {
        let inside = 0;
        for (let i = 0; i < s.points.length; i += 4)
          if (pointInPolygon(s.points[i]!, s.points[i + 1]!, poly)) inside++;
        return inside * 2 >= s.points.length / 4;
      })
      .map((s) => s.id);
    expect(selectByLasso(strokes, poly)).toEqual(naive);
  });

  it('selects from 2,000 strokes of 100 points with a 500-point lasso in under 60 ms', () => {
    const poly = blob(500);
    const strokes = page(2000, 100);
    selectByLasso(strokes, poly); // warm up
    const t0 = performance.now();
    selectByLasso(strokes, poly);
    const ms = performance.now() - t0;
    console.info(`lasso 2000x100 vs 500: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(60);
  });
});
