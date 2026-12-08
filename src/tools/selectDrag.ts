import type { View } from '../canvas/viewport';
import { pageToScreen } from '../canvas/viewport';
import { applyPoint, rotateAbout, scaleAbout, translate, type Matrix } from '../model/matrix';
import type { BBox } from '../model/types';

export type Handle = 'inside' | 'nw' | 'ne' | 'se' | 'sw' | 'rotate';

/** Half of a 44 px touch target. */
export const HANDLE_HIT_PX = 22;
/** How far above the top edge the rotate knob sits, in screen px. */
export const ROTATE_OFFSET_PX = 28;
const MIN_SCALE = 0.05;

export function corners(b: BBox): Record<'nw' | 'ne' | 'se' | 'sw', [number, number]> {
  return { nw: [b[0], b[1]], ne: [b[2], b[1]], se: [b[2], b[3]], sw: [b[0], b[3]] };
}

/** Screen position of the rotate knob for a selection box shown with matrix m. */
export function rotateKnob(b: BBox, m: Matrix, view: View): [number, number] {
  const [tx, ty] = applyPoint(m, (b[0] + b[2]) / 2, b[1]);
  const [sx, sy] = pageToScreen(view, tx, ty);
  return [sx, sy - ROTATE_OFFSET_PX];
}

/** Which part of the selection (shown with matrix m) a screen point is on, or null for outside. */
export function hitHandle(b: BBox, m: Matrix, view: View, sx: number, sy: number): Handle | null {
  const near = ([x, y]: [number, number]) => Math.hypot(sx - x, sy - y) <= HANDLE_HIT_PX;
  if (near(rotateKnob(b, m, view))) return 'rotate';
  for (const [name, [px, py]] of Object.entries(corners(b)) as [Handle, [number, number]][]) {
    const [tx, ty] = applyPoint(m, px, py);
    if (near(pageToScreen(view, tx, ty))) return name;
  }
  const [x0, y0] = pageToScreen(view, ...applyPoint(m, b[0], b[1]));
  const [x1, y1] = pageToScreen(view, ...applyPoint(m, b[2], b[3]));
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [t, btm] = y0 < y1 ? [y0, y1] : [y1, y0];
  return sx >= l && sx <= r && sy >= t && sy <= btm ? 'inside' : null;
}

const OPPOSITE = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' } as const;

/** The matrix for dragging a handle from start to now (page units). Scaling is proportional. */
export function dragMatrix(h: Handle, b: BBox, start: [number, number], now: [number, number]): Matrix {
  if (h === 'inside') return translate(now[0] - start[0], now[1] - start[1]);
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;
  if (h === 'rotate') {
    const a = Math.atan2(now[1] - cy, now[0] - cx) - Math.atan2(start[1] - cy, start[0] - cx);
    return rotateAbout(a, cx, cy);
  }
  const [ax, ay] = corners(b)[OPPOSITE[h]];
  const d0 = Math.hypot(start[0] - ax, start[1] - ay);
  const s = d0 > 0 ? Math.max(MIN_SCALE, Math.hypot(now[0] - ax, now[1] - ay) / d0) : 1;
  return scaleAbout(s, s, ax, ay);
}
