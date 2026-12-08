import { POINT_STRIDE } from '../model/types';

/** One straight segment from the first point to the last (x, y, p, t stride), even pressure. */
export function straightLine(points: ArrayLike<number>): number[] {
  const n = points.length;
  const first = [points[0]!, points[1]!, 0.5, points[3]!];
  if (n <= POINT_STRIDE) return first;
  return [...first, points[n - 4]!, points[n - 3]!, 0.5, points[n - 1]!];
}
