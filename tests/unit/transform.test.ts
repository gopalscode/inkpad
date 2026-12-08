import { describe, expect, it } from 'vitest';
import { applyMatrix } from '../../src/tools/transform';
import { compose, invertMatrix, rotateAbout, scaleAbout, translate } from '../../src/model/matrix';
import { strokeBBox, type Stroke } from '../../src/model/types';

function stroke(): Stroke {
  const points = new Float32Array([0, 0, 0.3, 0, 10, 5, 0.6, 8, 20, 0, 0.9, 16]);
  return {
    id: 's',
    pageId: 'p',
    tool: 'pen',
    pen: 'ballpoint',
    color: '#000',
    size: 4,
    opacity: 1,
    points,
    bbox: strokeBBox(points, 4),
    z: 3,
    createdAt: 0,
  };
}

describe('applyMatrix', () => {
  it('moves the points, keeps id, z, pressure and time, and recomputes bounds', () => {
    const s = applyMatrix(stroke(), translate(100, 50));
    expect(s.id).toBe('s');
    expect(s.z).toBe(3);
    expect(Array.from(s.points.slice(0, 4))).toEqual([100, 50, Float32Array.from([0.3])[0], 0]);
    expect(s.bbox[0]).toBeCloseTo(98);
    expect(s.bbox[1]).toBeCloseTo(48);
  });

  it('scales the line width with the area scale (sqrt of the determinant)', () => {
    expect(applyMatrix(stroke(), scaleAbout(2, 2, 0, 0)).size).toBeCloseTo(8);
    expect(applyMatrix(stroke(), rotateAbout(1, 0, 0)).size).toBeCloseTo(4);
  });

  it('applying the inverse restores the points within 1e-3', () => {
    const m = compose(rotateAbout(0.4, 5, 5), compose(scaleAbout(1.7, 1.7, 0, 0), translate(30, -12)));
    const back = applyMatrix(applyMatrix(stroke(), m), invertMatrix(m));
    const orig = stroke().points;
    back.points.forEach((v, i) => expect(v).toBeCloseTo(orig[i]!, 3));
    expect(back.size).toBeCloseTo(4, 3);
  });
});
