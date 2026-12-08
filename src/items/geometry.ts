import { applyPoint } from '../model/matrix';
import type { BBox } from '../model/types';
import { pointInPolygon } from '../tools/lasso';
import type { Item, ShapeData } from './types';

const ELLIPSE_STEPS = 48;
const ROUND_MAX = 16;
const ROUND_STEPS = 6;

/** A shape's outline in local units, and whether it closes. */
export function shapeOutline(d: ShapeData, w: number, h: number): { pts: number[]; closed: boolean } {
  switch (d.shape) {
    case 'line':
    case 'arrow':
    case 'double-arrow':
      return { pts: d.points?.length === 4 ? d.points : [0, 0, w, h], closed: false };
    case 'triangle':
      // a drawn triangle keeps its own corners; one from the menu points up
      return { pts: d.points?.length === 6 ? d.points : [w / 2, 0, w, h, 0, h], closed: true };
    case 'diamond':
      return { pts: [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2], closed: true };
    case 'polygon': {
      if (d.points && d.points.length >= 6) return { pts: d.points, closed: true };
      // a regular pentagon, point up, stretched to the box
      const pts: number[] = [];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        pts.push(w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2);
      }
      return { pts, closed: true };
    }
    case 'rounded-rect': {
      // quarter circles sampled at the corners, so hit tests and painting share one outline
      const r = Math.min(ROUND_MAX, Math.min(w, h) / 4);
      const pts: number[] = [];
      const corners: [number, number, number][] = [
        [w - r, r, -Math.PI / 2],
        [w - r, h - r, 0],
        [r, h - r, Math.PI / 2],
        [r, r, Math.PI],
      ];
      for (const [cx, cy, a0] of corners)
        for (let k = 0; k <= ROUND_STEPS; k++) {
          const a = a0 + (k / ROUND_STEPS) * (Math.PI / 2);
          pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
      return { pts, closed: true };
    }
    case 'ellipse': {
      const pts: number[] = [];
      for (let i = 0; i < ELLIPSE_STEPS; i++) {
        const a = (i / ELLIPSE_STEPS) * Math.PI * 2;
        pts.push(w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2);
      }
      return { pts, closed: true };
    }
    default:
      return { pts: [0, 0, w, 0, w, h, 0, h], closed: true };
  }
}

/** Half the drawn line width: how far ink reaches beyond the geometry. */
function reach(item: Item): number {
  return item.kind === 'shape' ? item.data.width / 2 : 1;
}

/** The item's box corners on the page: (0,0), (w,0), (w,h), (0,h) through its transform. */
export function itemCorners(item: Item): [number, number][] {
  const m = item.transform;
  return [
    applyPoint(m, 0, 0),
    applyPoint(m, item.w, 0),
    applyPoint(m, item.w, item.h),
    applyPoint(m, 0, item.h),
  ];
}

/** Page-space bounding box, padded by half the line width. */
export function itemBBox(item: Item): BBox {
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  const pts = item.kind === 'shape' ? pagePoints(item) : itemCorners(item).flat();
  for (let i = 0; i < pts.length; i += 2) {
    b[0] = Math.min(b[0], pts[i]!);
    b[1] = Math.min(b[1], pts[i + 1]!);
    b[2] = Math.max(b[2], pts[i]!);
    b[3] = Math.max(b[3], pts[i + 1]!);
  }
  const r = reach(item);
  return [b[0] - r, b[1] - r, b[2] + r, b[3] + r];
}

/** A shape's outline points on the page (x, y pairs). */
export function pagePoints(item: Item & { kind: 'shape' }): number[] {
  const { pts } = shapeOutline(item.data, item.w, item.h);
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) out.push(...applyPoint(item.transform, pts[i]!, pts[i + 1]!));
  return out;
}

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Whether a point (page units) within r of it touches the item, using its transformed shape.
 * Lines and outlines are hit near the line; filled shapes, text and tables anywhere inside.
 */
export function itemHit(item: Item, x: number, y: number, r: number): boolean {
  if (x < item.bbox[0] - r || x > item.bbox[2] + r || y < item.bbox[1] - r || y > item.bbox[3] + r)
    return false;
  if (item.kind !== 'shape') return pointInPolygon(x, y, itemCorners(item).flat());
  const pts = pagePoints(item);
  const { closed } = shapeOutline(item.data, item.w, item.h);
  if (closed && item.data.fill !== 'none' && pointInPolygon(x, y, pts)) return true;
  const n = pts.length / 2;
  const segs = closed ? n : n - 1;
  const limit = r + reach(item);
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    if (distSeg(x, y, pts[i * 2]!, pts[i * 2 + 1]!, pts[j * 2]!, pts[j * 2 + 1]!) <= limit) return true;
  }
  return false;
}

/** An item is lassoed when at least 3 of its 4 corners and its centre fall inside. */
export function itemInPolygon(item: Item, contains: (x: number, y: number) => boolean): boolean {
  const pts = itemCorners(item);
  pts.push(applyPoint(item.transform, item.w / 2, item.h / 2));
  return pts.filter(([x, y]) => contains(x, y)).length >= 3;
}

/** Whether an eraser path (x, y pairs; one pair is a tap) of radius r touches the item. */
export function itemTouched(item: Item, path: number[], r: number): boolean {
  const step = Math.max(r, 1);
  if (path.length === 2) return itemHit(item, path[0]!, path[1]!, r);
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [ax, ay, bx, by] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k <= n; k++)
      if (itemHit(item, ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, r)) return true;
  }
  return false;
}
