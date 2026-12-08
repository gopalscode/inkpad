/** A straightedge on the page: centre, turn (radians), and size, in page units. */
export interface Ruler {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export const RULER_LENGTH = 600;
export const RULER_WIDTH = 64;
/** Turns this close to 0°, 45° or 90° settle on them. */
const ANGLE_SNAP = (2 * Math.PI) / 180;

/** A point in the ruler's frame: u along it, v across it (0 on the centre line). */
function local(r: Ruler, px: number, py: number): [number, number] {
  const [c, s] = [Math.cos(r.angle), Math.sin(r.angle)];
  const [dx, dy] = [px - r.x, py - r.y];
  return [dx * c + dy * s, -dx * s + dy * c];
}

function page(r: Ruler, u: number, v: number): [number, number] {
  const [c, s] = [Math.cos(r.angle), Math.sin(r.angle)];
  return [r.x + u * c - v * s, r.y + u * s + v * c];
}

/** Which long edge a point is within `within` of (-1 top, 1 bottom), or 0 for neither. */
export function nearEdge(r: Ruler, px: number, py: number, within: number): -1 | 0 | 1 {
  const [u, v] = local(r, px, py);
  if (Math.abs(u) > r.length / 2 + within) return 0;
  const half = r.width / 2;
  const top = Math.abs(v + half);
  const bottom = Math.abs(v - half);
  if (Math.min(top, bottom) > within) return 0;
  return top <= bottom ? -1 : 1;
}

/** The point moved onto one long edge (-1 top, 1 bottom) of the ruler. */
export function projectToEdge(r: Ruler, edge: -1 | 1, px: number, py: number): [number, number] {
  const [u] = local(r, px, py);
  return page(r, u, (edge * r.width) / 2);
}

/** The point projected onto the nearer long edge when it is within `within`, else null. */
export function snapToRuler(r: Ruler, px: number, py: number, within: number): [number, number] | null {
  const edge = nearEdge(r, px, py, within);
  return edge ? projectToEdge(r, edge, px, py) : null;
}

/** Whether a point lies on the ruler's body, grown by pad on every side. */
export function onRuler(r: Ruler, px: number, py: number, pad: number): boolean {
  const [u, v] = local(r, px, py);
  return Math.abs(u) <= r.length / 2 + pad && Math.abs(v) <= r.width / 2 + pad;
}

type Pair = [[number, number], [number, number]];

/** The ruler carried by two fingers: moved with their midpoint, turned with the line between them. */
export function rulerFromTwoFingers(prev: Pair, next: Pair, r: Ruler): Ruler {
  const mid = (p: Pair): [number, number] => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
  const ang = (p: Pair) => Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
  const [m0, m1] = [mid(prev), mid(next)];
  const turn = ang(next) - ang(prev);
  // the ruler's centre swings about the fingers' midpoint
  const [dx, dy] = [r.x - m0[0], r.y - m0[1]];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return { ...r, x: m1[0] + dx * c - dy * s, y: m1[1] + dx * s + dy * c, angle: r.angle + turn };
}

/** An angle settled on the nearest multiple of 45° when within 2° of it. */
export function snapAngle(angle: number): number {
  const q = Math.PI / 4;
  const near = Math.round(angle / q) * q;
  return Math.abs(angle - near) <= ANGLE_SNAP ? near : angle;
}

/** The angle shown while turning: whole degrees, 0 to 179 (a ruler has no direction). */
export function rulerDegrees(angle: number): number {
  const d = Math.round((angle * 180) / Math.PI) % 180;
  return d < 0 ? d + 180 : d;
}
