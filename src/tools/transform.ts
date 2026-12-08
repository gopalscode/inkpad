import { applyPoint, type Matrix } from '../model/matrix';
import { POINT_STRIDE, strokeBBox, type Stroke } from '../model/types';

/**
 * The stroke moved by m: same id, z, pressure and timing; width scaled by the area scale
 * (√|det|); bounds from the moved points. Callers refresh ink bounds once the outline is redrawn.
 */
export function applyMatrix(stroke: Stroke, m: Matrix): Stroke {
  const src = stroke.points;
  const points = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += POINT_STRIDE) {
    const [x, y] = applyPoint(m, src[i]!, src[i + 1]!);
    points[i] = x;
    points[i + 1] = y;
    points[i + 2] = src[i + 2]!;
    points[i + 3] = src[i + 3]!;
  }
  const size = stroke.size * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  return { ...stroke, points, size, bbox: strokeBBox(points, size) };
}
