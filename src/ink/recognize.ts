import type { ShapeKind } from '../items/types';
import { POINT_STRIDE, type BBox } from '../model/types';

/**
 * A drawn stroke read as a clean shape. `box` is the shape's box before `rotation` (radians) is
 * applied about the box centre; `points` are local corners or line ends inside the box.
 */
export interface Recognized {
  kind: ShapeKind;
  box: BBox;
  rotation: number;
  points?: number[];
}

const SAMPLES = 64;
/** Path length over box diagonal above this is a scribble, not a shape. */
const SCRIBBLE_RATIO = 6;
/** Ends this close (fraction of the diagonal) make a closed shape. */
const CLOSED_GAP = 0.2;
const LINE_RESIDUAL = 0.04;
const ELLIPSE_RESIDUAL = 0.12;
/** Corner simplification tolerance, a fraction of the diagonal. */
const CORNER_TOLERANCE = 0.06;
/** A bend sharper than this counts as a corner. */
const MIN_TURN = (25 * Math.PI) / 180;
const RIGHT_ANGLE_SLACK = (25 * Math.PI) / 180;
/** Turns within this of square to the page snap to it. */
const AXIS_SNAP = (4 * Math.PI) / 180;
/** Smallest box diagonal worth snapping, page units. */
const MIN_SIZE = 8;

type Pt = [number, number];

/** Read a stroke (x, y, p, t samples) as a line, arrow, ellipse or polygon, or null when it is none. */
export function recognize(samples: ArrayLike<number>): Recognized | null {
  const raw: Pt[] = [];
  for (let i = 0; i + 1 < samples.length; i += POINT_STRIDE) raw.push([samples[i]!, samples[i + 1]!]);
  if (raw.length < 2) return null;
  const diag = boxDiag(raw);
  if (diag < MIN_SIZE) return null;
  // measured along the resampled path, so hand tremor does not count as length
  const pts = resample(raw, SAMPLES);
  if (pathLength(pts) / diag > SCRIBBLE_RATIO) return null;
  const closed = dist(pts[0]!, pts.at(-1)!) < CLOSED_GAP * diag;
  return closed ? closedShape(pts.slice(0, -1), diag) : openShape(pts);
}

// ---- open strokes: lines and arrows -----------------------------------------

function openShape(pts: Pt[]): Recognized | null {
  return arrow(pts) ?? line(pts, 'line');
}

/** A straight run from the first point to the last, or null. */
function line(pts: Pt[], kind: 'line' | 'arrow'): Recognized | null {
  const span = dist(pts[0]!, pts.at(-1)!);
  if (span < MIN_SIZE) return null;
  const fit = lineFit(pts);
  if (fit.residual / span > LINE_RESIDUAL) return null;
  // ends projected onto the fitted line, then square to the page when nearly so
  let [a, b] = [fit.project(pts[0]!), fit.project(pts.at(-1)!)];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const off = nearestAxis(angle);
  if (Math.abs(off) < AXIS_SNAP) {
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const half = dist(a, b) / 2;
    const snapped = angle - off;
    const u: Pt = [Math.cos(snapped) * half, Math.sin(snapped) * half];
    [a, b] = [
      [mid[0] - u[0], mid[1] - u[1]],
      [mid[0] + u[0], mid[1] + u[1]],
    ];
  }
  const box: BBox = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  return {
    kind,
    box,
    rotation: 0,
    points: [a[0] - box[0], a[1] - box[1], b[0] - box[0], b[1] - box[1]],
  };
}

/** A straight shaft to the point farthest from the start, then a short V drawn around that tip. */
function arrow(pts: Pt[]): Recognized | null {
  let tip = 0;
  for (let i = 1; i < pts.length; i++) if (dist(pts[0]!, pts[i]!) > dist(pts[0]!, pts[tip]!)) tip = i;
  const shaft = pts.slice(0, tip + 1);
  const tail = pts.slice(tip);
  const shaftLen = dist(pts[0]!, pts[tip]!);
  const tailLen = pathLength(tail);
  // a head is a few short strokes; how far it may stray is bounded just below
  if (tail.length < 3 || tailLen < 0.1 * shaftLen || tailLen > shaftLen) return null;
  // the head stays near the tip and stands off the shaft line
  if (tail.some((p) => dist(p, pts[tip]!) > 0.35 * shaftLen)) return null;
  const fit = lineFit(shaft);
  if (Math.max(...tail.map((p) => fit.distance(p))) < 0.05 * shaftLen) return null;
  return line(shaft, 'arrow');
}

// ---- closed strokes: ellipses and polygons ----------------------------------

function closedShape(pts: Pt[], diag: number): Recognized | null {
  const c = centroid(pts);
  const rot = squared(principalAngle(pts, c));
  const ellipse = ellipseFit(pts, c, rot);
  if (ellipse.residual < ELLIPSE_RESIDUAL) {
    // radii from the fit, not the outermost points, so a wobbly hand does not grow the shape
    return turnedBox('ellipse', c, rot, [-ellipse.rx, -ellipse.ry, ellipse.rx, ellipse.ry]);
  }
  const corners = cornersOf(pts, diag);
  if (corners.length < 3 || corners.length > 6) return null;
  if (corners.length === 3) return polygon('triangle', corners);
  if (corners.length === 4) {
    if (onMidSides(corners, diag)) return { kind: 'diamond', box: bboxOf(corners), rotation: 0 };
    if (turns(corners).every((t) => Math.abs(Math.abs(t) - Math.PI / 2) < RIGHT_ANGLE_SLACK)) {
      const edge = squared(Math.atan2(corners[1]![1] - corners[0]![1], corners[1]![0] - corners[0]![0]));
      // each side sits halfway between the two corners nearest it
      const local = corners.map((p) => toFrame(p, c, edge));
      const us = local.map((p) => p[0]).sort((a, b) => a - b);
      const vs = local.map((p) => p[1]).sort((a, b) => a - b);
      const mean = (a: number, b: number) => (a + b) / 2;
      return turnedBox('rect', c, edge, [
        mean(us[0]!, us[1]!),
        mean(vs[0]!, vs[1]!),
        mean(us[2]!, us[3]!),
        mean(vs[2]!, vs[3]!),
      ]);
    }
  }
  return polygon('polygon', corners);
}

/** An angle folded to within ±45° of square to the page, and snapped square when close. */
function squared(angle: number): number {
  const rot = nearestAxis(angle);
  return Math.abs(rot) < AXIS_SNAP ? 0 : rot;
}

/** A point in the frame turned by rot about c. */
function toFrame([x, y]: Pt, c: Pt, rot: number): Pt {
  const [cos, sin] = [Math.cos(-rot), Math.sin(-rot)];
  return [(x - c[0]) * cos - (y - c[1]) * sin, (x - c[0]) * sin + (y - c[1]) * cos];
}

/** A box given in the turned frame about c, as a page box turned about its own centre. */
function turnedBox(kind: 'ellipse' | 'rect', c: Pt, rot: number, [x0, y0, x1, y1]: BBox): Recognized {
  const [mu, mv] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const pc: Pt = [
    c[0] + mu * Math.cos(rot) - mv * Math.sin(rot),
    c[1] + mu * Math.sin(rot) + mv * Math.cos(rot),
  ];
  const [hw, hh] = [(x1 - x0) / 2, (y1 - y0) / 2];
  return { kind, box: [pc[0] - hw, pc[1] - hh, pc[0] + hw, pc[1] + hh], rotation: rot };
}

function polygon(kind: 'triangle' | 'polygon', corners: Pt[]): Recognized {
  const box = bboxOf(corners);
  return { kind, box, rotation: 0, points: corners.flatMap(([x, y]) => [x - box[0], y - box[1]]) };
}

/** Corners of a closed path: Douglas–Peucker split at the point farthest from the start, then bends only. */
function cornersOf(pts: Pt[], diag: number): Pt[] {
  const tol = CORNER_TOLERANCE * diag;
  let far = 0;
  for (let i = 1; i < pts.length; i++) if (dist(pts[0]!, pts[i]!) > dist(pts[0]!, pts[far]!)) far = i;
  const loop = [...pts, pts[0]!];
  const keep = [...simplify(loop.slice(0, far + 1), tol), ...simplify(loop.slice(far), tol).slice(1, -1)];
  // drop near-duplicates, then any vertex that barely bends (the start often sits mid-side)
  let out = keep.filter((p, i) => i === 0 || dist(p, keep[i - 1]!) > 0.08 * diag);
  out = mergeSplitCorners(out, diag);
  for (let changed = true; changed && out.length > 2;) {
    changed = false;
    const t = turns(out);
    const i = t.findIndex((a) => Math.abs(a) < MIN_TURN);
    if (i >= 0) {
      out = out.filter((_, k) => k !== i);
      changed = true;
    }
  }
  return out;
}

/**
 * A rounded or overshot corner often simplifies to two vertices a short way apart. Two neighbours
 * closer than this fraction of the diagonal become one corner where their outer edges meet.
 */
const SPLIT_CORNER = 0.15;

function mergeSplitCorners(poly: Pt[], diag: number): Pt[] {
  let out = poly;
  for (let merged = true; merged && out.length > 3;) {
    merged = false;
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (dist(out[i]!, out[j]!) >= SPLIT_CORNER * diag) continue;
      const before = out[(i - 1 + n) % n]!;
      const after = out[(j + 1) % n]!;
      const mid: Pt = [(out[i]![0] + out[j]![0]) / 2, (out[i]![1] + out[j]![1]) / 2];
      const meet = intersect(before, out[i]!, out[j]!, after);
      // edges that barely turn can meet far away: then the midpoint is the better corner
      const corner = meet && dist(meet, mid) < SPLIT_CORNER * diag ? meet : mid;
      out = out.flatMap((p, k) => (k === i ? [corner] : k === j ? [] : [p]));
      merged = true;
      break;
    }
  }
  return out;
}

/** Where the line through a, b meets the line through c, d (null when nearly parallel). */
function intersect(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const [r1, r2] = [
    [b[0] - a[0], b[1] - a[1]],
    [d[0] - c[0], d[1] - c[1]],
  ] as const;
  const den = r1[0] * r2[1] - r1[1] * r2[0];
  if (Math.abs(den) < 1e-9 * Math.hypot(...r1) * Math.hypot(...r2) + 1e-12) return null;
  const t = ((c[0] - a[0]) * r2[1] - (c[1] - a[1]) * r2[0]) / den;
  return [a[0] + r1[0] * t, a[1] + r1[1] * t];
}

function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0]!, pts.at(-1)!];
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i]!, a, b);
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

/** Signed bend at each vertex of a closed polygon. */
function turns(poly: Pt[]): number[] {
  return poly.map((p, i) => {
    const prev = poly[(i - 1 + poly.length) % poly.length]!;
    const next = poly[(i + 1) % poly.length]!;
    const a1 = Math.atan2(p[1] - prev[1], p[0] - prev[0]);
    const a2 = Math.atan2(next[1] - p[1], next[0] - p[0]);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  });
}

/** Each corner close to the middle of a different side of the corners' box. */
function onMidSides(corners: Pt[], diag: number): boolean {
  const [x0, y0, x1, y1] = bboxOf(corners);
  const mids: Pt[] = [
    [(x0 + x1) / 2, y0],
    [x1, (y0 + y1) / 2],
    [(x0 + x1) / 2, y1],
    [x0, (y0 + y1) / 2],
  ];
  return mids.every((m) => corners.some((c) => dist(c, m) < 0.12 * diag));
}

/** How far the points are from the best axis-aligned (in the turned frame) ellipse, algebraically. */
function ellipseFit(pts: Pt[], c: Pt, angle: number): { residual: number; rx: number; ry: number } {
  const [cos, sin] = [Math.cos(-angle), Math.sin(-angle)];
  // least squares for A·u² + B·v² = 1
  let [suu, svv, suv, su, sv] = [0, 0, 0, 0, 0];
  const uv = pts.map(([x, y]) => {
    const u = (x - c[0]) * cos - (y - c[1]) * sin;
    const v = (x - c[0]) * sin + (y - c[1]) * cos;
    const [u2, v2] = [u * u, v * v];
    suu += u2 * u2;
    svv += v2 * v2;
    suv += u2 * v2;
    su += u2;
    sv += v2;
    return [u2, v2] as const;
  });
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-12) return { residual: Infinity, rx: 0, ry: 0 };
  const A = (su * svv - sv * suv) / det;
  const B = (sv * suu - su * suv) / det;
  if (A <= 0 || B <= 0) return { residual: Infinity, rx: 0, ry: 0 };
  const residual = uv.reduce((s, [u2, v2]) => s + Math.abs(A * u2 + B * v2 - 1), 0) / uv.length;
  return { residual, rx: 1 / Math.sqrt(A), ry: 1 / Math.sqrt(B) };
}

// ---- geometry helpers --------------------------------------------------------

/** Total least squares line: RMS perpendicular distance, plus projection and distance helpers. */
function lineFit(pts: Pt[]) {
  const c = centroid(pts);
  const angle = principalAngle(pts, c);
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  const distance = (p: Pt) => Math.abs((p[0] - c[0]) * -uy + (p[1] - c[1]) * ux);
  const residual = Math.sqrt(pts.reduce((s, p) => s + distance(p) ** 2, 0) / pts.length);
  const project = (p: Pt): Pt => {
    const t = (p[0] - c[0]) * ux + (p[1] - c[1]) * uy;
    return [c[0] + ux * t, c[1] + uy * t];
  };
  return { residual, distance, project };
}

/** The direction of greatest spread through c. */
function principalAngle(pts: Pt[], c: Pt): number {
  let [xx, yy, xy] = [0, 0, 0];
  for (const [x, y] of pts) {
    const [dx, dy] = [x - c[0], y - c[1]];
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  return 0.5 * Math.atan2(2 * xy, xx - yy);
}

/** The signed difference between an angle and the nearest multiple of 90°. */
function nearestAxis(angle: number): number {
  const q = Math.PI / 2;
  return angle - Math.round(angle / q) * q;
}

function resample(pts: Pt[], n: number): Pt[] {
  const total = pathLength(pts);
  if (total === 0) return Array.from({ length: n }, () => pts[0]!);
  const step = total / (n - 1);
  const out: Pt[] = [pts[0]!];
  let carry = 0;
  for (let i = 1; i < pts.length && out.length < n; i++) {
    let [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    let seg = Math.hypot(bx - ax, by - ay);
    while (carry + seg >= step && out.length < n) {
      const f = (step - carry) / seg;
      [ax, ay] = [ax + (bx - ax) * f, ay + (by - ay) * f];
      out.push([ax, ay]);
      seg = Math.hypot(bx - ax, by - ay);
      carry = 0;
    }
    carry += seg;
  }
  while (out.length < n) out.push(pts.at(-1)!);
  return out;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1]!, pts[i]!);
  return l;
}

function centroid(pts: Pt[]): Pt {
  let [x, y] = [0, 0];
  for (const p of pts) [x, y] = [x + p[0], y + p[1]];
  return [x / pts.length, y / pts.length];
}

function bboxOf(pts: Pt[]): BBox {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function boxDiag(pts: Pt[]): number {
  const [x0, y0, x1, y1] = bboxOf(pts);
  return Math.hypot(x1 - x0, y1 - y0);
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
