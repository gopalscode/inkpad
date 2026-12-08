import type { Item } from './types';

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nums = (v: unknown, len?: number): v is number[] =>
  Array.isArray(v) && (len === undefined || v.length === len) && v.every(num);
const str = (v: unknown): v is string => typeof v === 'string';
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const SHAPES = [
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

function validData(kind: unknown, d: Record<string, unknown>): boolean {
  if (!str(d.color)) return false;
  if (kind === 'shape')
    return SHAPES.includes(d.shape as string) && num(d.width) && (d.points === undefined || nums(d.points));
  if (kind === 'text') return str(d.text) && num(d.size) && str(d.font);
  if (kind === 'table')
    return (
      nums(d.cols) &&
      nums(d.rows) &&
      num(d.size) &&
      Array.isArray(d.cells) &&
      d.cells.length === (d.rows as number[]).length &&
      d.cells.every((r) => Array.isArray(r) && r.length === (d.cols as number[]).length && r.every(str))
    );
  return false;
}

/**
 * Whether a stored record is an item the painter and the spatial index can use. A damaged record
 * (a bad backup, an interrupted write) is skipped rather than allowed to stop the page opening.
 */
export function isValidItem(v: unknown): v is Item {
  if (!obj(v)) return false;
  return (
    str(v.id) &&
    str(v.pageId) &&
    num(v.w) &&
    num(v.h) &&
    num(v.z) &&
    nums(v.transform, 6) &&
    nums(v.bbox, 4) &&
    obj(v.data) &&
    validData(v.kind, v.data)
  );
}
