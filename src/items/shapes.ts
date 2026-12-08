import { applyPoint, compose, IDENTITY, rotateAbout, translate, type Matrix } from '../model/matrix';
import type { Recognized } from '../ink/recognize';
import type { ID } from '../model/types';
import { ulid } from '../model/ulid';
import { itemBBox, shapeOutline } from './geometry';
import type { ShapeData, ShapeItem, ShapeKind } from './types';

export const SHAPE_KINDS: ShapeKind[] = [
  'line',
  'arrow',
  'double-arrow',
  'rect',
  'rounded-rect',
  'ellipse',
  'triangle',
  'diamond',
  'polygon',
];

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  line: 'Line',
  arrow: 'Arrow',
  'double-arrow': 'Double arrow',
  rect: 'Rectangle',
  'rounded-rect': 'Rounded rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  diamond: 'Diamond',
  polygon: 'Pentagon',
};

/** What a tap without a drag places. */
const DEFAULT_W = 120;
const DEFAULT_H = 80;

/** The filled head at (x1, y1) of a line from (x0, y0): tip, then the two base corners. */
export function arrowHead(x0: number, y0: number, x1: number, y1: number, width: number): number[] {
  const len = Math.max(10, width * 4);
  const d = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ux = (x1 - x0) / d;
  const uy = (y1 - y0) / d;
  const bx = x1 - ux * len;
  const by = y1 - uy * len;
  const half = len / 2;
  return [x1, y1, bx - uy * half, by + ux * half, bx + uy * half, by - ux * half];
}

/**
 * The outline to stroke (and fill when closed) and any arrow heads to fill, traced through m
 * (local → page) so line widths stay even however the box is stretched.
 */
export function shapePaths(
  d: ShapeData,
  w: number,
  h: number,
  m: Matrix = IDENTITY,
): { outline: Path2D; closed: boolean; heads: Path2D | null } {
  const { pts: local, closed } = shapeOutline(d, w, h);
  const pts: number[] = [];
  for (let i = 0; i < local.length; i += 2) pts.push(...applyPoint(m, local[i]!, local[i + 1]!));
  let heads: Path2D | null = null;
  if (d.shape === 'arrow' || d.shape === 'double-arrow') {
    heads = new Path2D();
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    const ends: [number, number, number, number][] = [[x0, y0, x1, y1]];
    if (d.shape === 'double-arrow') ends.push([x1, y1, x0, y0]);
    for (const [ax, ay, bx, by] of ends) {
      const head = arrowHead(ax, ay, bx, by, d.width);
      heads.moveTo(head[0]!, head[1]!);
      heads.lineTo(head[2]!, head[3]!);
      heads.lineTo(head[4]!, head[5]!);
      heads.closePath();
    }
    // stop the line inside the head so its round cap never pokes past the tip
    const back = Math.max(10, d.width * 4) / 2;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [ux, uy] = [(x1 - x0) / len, (y1 - y0) / len];
    const short = Math.min(back, len / 2);
    pts[2] = x1 - ux * short;
    pts[3] = y1 - uy * short;
    if (d.shape === 'double-arrow') {
      pts[0] = x0 + ux * short;
      pts[1] = y0 + uy * short;
    }
  }
  const outline = new Path2D();
  outline.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i < pts.length; i += 2) outline.lineTo(pts[i]!, pts[i + 1]!);
  if (closed) outline.closePath();
  return { outline, closed, heads };
}

/**
 * The shape a drag from (x0, y0) to (x1, y1) places, in page units. A tap (no drag) places the
 * default size centred on it. Lines keep their direction in local ends inside the spanned box.
 */
export function placedShape(
  kind: ShapeKind,
  style: Pick<ShapeData, 'color' | 'width' | 'fill'>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  pageId: ID,
): ShapeItem {
  const isLine = kind === 'line' || kind === 'arrow' || kind === 'double-arrow';
  if (x0 === x1 && y0 === y1) {
    if (isLine) [x0, x1, y1] = [x0 - DEFAULT_W / 2, x0 + DEFAULT_W / 2, y0];
    else [x0, y0, x1, y1] = [x0 - DEFAULT_W / 2, y0 - DEFAULT_H / 2, x0 + DEFAULT_W / 2, y0 + DEFAULT_H / 2];
  }
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const data: ShapeData = { shape: kind, ...style };
  if (isLine) data.points = [x0 - left, y0 - top, x1 - left, y1 - top];
  const item: ShapeItem = {
    id: ulid(),
    pageId,
    kind: 'shape',
    // a flat line still has a box to hold and hit
    w: Math.max(1, Math.abs(x1 - x0)),
    h: Math.max(1, Math.abs(y1 - y0)),
    transform: translate(left, top),
    bbox: [0, 0, 0, 0],
    z: 0,
    createdAt: Date.now(),
    data,
  };
  item.bbox = itemBBox(item);
  return item;
}

/** A recognised drawing as a shape item: its box laid out, then turned about the box centre. */
export function recognizedItem(
  r: Recognized,
  style: Pick<ShapeData, 'color' | 'width' | 'fill'>,
  pageId: ID,
): ShapeItem {
  const [x0, y0, x1, y1] = r.box;
  const data: ShapeData = { shape: r.kind, ...style };
  if (r.points) data.points = r.points;
  const item: ShapeItem = {
    id: ulid(),
    pageId,
    kind: 'shape',
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0),
    transform: compose(rotateAbout(r.rotation, (x0 + x1) / 2, (y0 + y1) / 2), translate(x0, y0)),
    bbox: [0, 0, 0, 0],
    z: 0,
    createdAt: Date.now(),
    data,
  };
  item.bbox = itemBBox(item);
  return item;
}
