import { itemBBox } from '../items/geometry';
import { textBoxHeight } from '../items/text';
import type { Fill, Item, ShapeData, ShapeItem, ShapeKind, TextItem } from '../items/types';
import { translate } from '../model/matrix';
import type { ID } from '../model/types';
import { ulid } from '../model/ulid';
import { applyMatrix } from '../tools/transform';

export interface StampStyle {
  color: string;
  width: number;
}

/** A stamp's items laid out from (0, 0), and the box they fill. */
export interface Built {
  items: Item[];
  w: number;
  h: number;
}

export interface StampParam {
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
}

export interface StampDef {
  id: string;
  name: string;
  group: 'Basic' | 'DSA' | 'Flowchart' | 'Other';
  params: StampParam[];
  build(p: Record<string, number>, style: StampStyle): Built;
}

const base = (x: number, y: number, w: number, h: number) => ({
  id: ulid(),
  pageId: '',
  w,
  h,
  transform: translate(x, y),
  bbox: [0, 0, 0, 0] as [number, number, number, number],
  z: 0,
  createdAt: Date.now(),
});

/** A shape in the box at (x, y), w × h. */
export function shape(
  kind: ShapeKind,
  x: number,
  y: number,
  w: number,
  h: number,
  st: StampStyle,
  opts: { fill?: Fill; points?: number[] } = {},
): ShapeItem {
  const data: ShapeData = { shape: kind, color: st.color, width: st.width, fill: opts.fill ?? 'none' };
  if (opts.points) data.points = opts.points;
  const it: ShapeItem = { ...base(x, y, Math.max(1, w), Math.max(1, h)), kind: 'shape', data };
  it.bbox = itemBBox(it);
  return it;
}

/** A line, arrow or double arrow between two points. */
export function link(
  kind: 'line' | 'arrow' | 'double-arrow',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  st: StampStyle,
): ShapeItem {
  const [l, t] = [Math.min(x0, x1), Math.min(y0, y1)];
  return shape(kind, l, t, Math.abs(x1 - x0), Math.abs(y1 - y0), st, {
    points: [x0 - l, y0 - t, x1 - l, y1 - t],
  });
}

/** One line of text, centred in a box w wide whose top is at y. */
export function label(text: string, x: number, y: number, w: number, size: number, st: StampStyle): TextItem {
  const it: TextItem = {
    ...base(x, y, w, textBoxHeight(1, size)),
    kind: 'text',
    data: {
      text,
      font: 'sans',
      size,
      color: st.color,
      bold: false,
      italic: false,
      code: false,
      align: 'center',
    },
  };
  it.bbox = itemBBox(it);
  return it;
}

/** A label centred inside a box (x, y, w, h). */
export function inside(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  st: StampStyle,
) {
  return label(text, x, y + (h - textBoxHeight(1, size)) / 2, w, size, st);
}

/** The height of one line of label text. */
export const lineH = (size: number) => textBoxHeight(1, size);

/**
 * A stamp ready for the page: built with these settings, centred on (x, y), every item with a fresh
 * id and one shared group so they select and move together.
 */
export function placeStamp(
  def: StampDef,
  params: Record<string, number>,
  x: number,
  y: number,
  style: StampStyle,
  pageId: ID,
): Item[] {
  const { items, w, h } = def.build(params, style);
  const group = ulid();
  const m = translate(x - w / 2, y - h / 2);
  return items.map((it) => ({ ...applyMatrix({ ...it, id: ulid(), group, pageId }, m) }));
}
