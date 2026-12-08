import type { Matrix } from './matrix';
import type { Element } from '../items/types';

export type ID = string;
export type PenKind = 'ballpoint' | 'fountain' | 'brush' | 'mono';
export type BBox = [minX: number, minY: number, maxX: number, maxY: number];

/** Points are interleaved x, y, pressure, time (ms since stroke start), stride 4, in page units. */
export const POINT_STRIDE = 4;

export interface Stroke {
  id: ID;
  pageId: ID;
  tool: 'pen' | 'highlighter';
  pen: PenKind;
  color: string;
  size: number;
  opacity: number;
  points: Float32Array;
  bbox: BBox;
  z: number;
  audioOffsetMs?: number;
  createdAt: number;
}

export interface ViewState {
  notebookId: ID;
  pageId: ID;
  x: number;
  y: number;
  zoom: number;
  /** M1 only; the selected tool now lives in the 'tools' setting. */
  pen?: PenKind;
}

/** The restyleable fields of a stroke (z covers bring-to-front and send-to-back). */
export interface StylePatch {
  color?: string;
  size?: number;
  opacity?: number;
  z?: number;
  /** An item's whole data (text and table edits). */
  data?: unknown;
  /** An item's box, which grows with its text or rows. */
  w?: number;
  h?: number;
}

/**
 * Field names are from v0.2, when only strokes existed; they hold any element (stroke or item) so
 * history persisted by v0.2 still replays.
 */
export type Command =
  | { type: 'add'; strokes: Element[] }
  | { type: 'remove'; strokes: Element[] }
  | { type: 'replace'; removed: Element[]; added: Element[] }
  /** Compact: ids and one matrix, however many elements moved (SPEC §8.5). */
  | { type: 'transform'; ids: ID[]; matrix: Matrix }
  /** before[i] and after[i] belong to ids[i]. */
  | { type: 'style'; ids: ID[]; before: StylePatch[]; after: StylePatch[] };

export function strokeBBox(points: Float32Array, size: number): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += POINT_STRIDE) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = size / 2;
  return [minX - pad, minY - pad, maxX + pad, maxY + pad];
}
