import type { Matrix } from '../model/matrix';
import type { BBox, ID, Stroke } from '../model/types';

export type ShapeKind =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'polygon';
export type Fill = 'none' | 'solid' | 'tint';

export interface ShapeData {
  shape: ShapeKind;
  color: string;
  /** Line width in page units. */
  width: number;
  fill: Fill;
  /** Local vertices: the two ends of a line or arrow, or a polygon's corners (x, y pairs). */
  points?: number[];
}

export interface TextData {
  text: string;
  font: 'sans' | 'serif' | 'mono';
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  /** Labels (diagram indices, flowchart text) are centred; typed notes start at the left. */
  align?: 'left' | 'center';
}

export interface TableData {
  /** Column widths and row heights in local units. */
  cols: number[];
  rows: number[];
  /** cells[row][col]. */
  cells: string[][];
  color: string;
  /** Text size in page units. */
  size: number;
}

/**
 * A vector element drawn in local units inside a w × h box and placed on the page by transform
 * (local → page), so move, scale and rotate are one matrix like they are for ink.
 */
interface ItemBase {
  id: ID;
  pageId: ID;
  w: number;
  h: number;
  transform: Matrix;
  bbox: BBox;
  z: number;
  /** Items placed together (a stamp) share a group and are selected together. */
  group?: ID;
  createdAt: number;
}
export interface ShapeItem extends ItemBase {
  kind: 'shape';
  data: ShapeData;
}
export interface TextItem extends ItemBase {
  kind: 'text';
  data: TextData;
}
export interface TableItem extends ItemBase {
  kind: 'table';
  data: TableData;
}
export type Item = ShapeItem | TextItem | TableItem;

/** Anything on a page: ink or an item. */
export type Element = Stroke | Item;

export function isItem(e: Element): e is Item {
  return 'kind' in e;
}
