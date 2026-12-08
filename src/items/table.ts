import { displayColor } from '../tools/palette';
import { fontFor, layoutText, LINE_HEIGHT } from './text';
import type { TableData, TableItem } from './types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const MIN_COL = 24;
export const DEFAULT_COL = 120;
export const CELL_PAD = 8;
export const MAX_ROWS = 20;
export const MAX_COLS = 12;

/** A row's height with one line of text. */
export const rowHeightFor = (size: number) => Math.round(size * LINE_HEIGHT + CELL_PAD * 2);

const font = (size: number) => fontFor({ font: 'sans', size, bold: false, italic: false, code: false });

export function emptyTable(rows: number, cols: number, color: string, size: number): TableData {
  return {
    cols: Array.from({ length: cols }, () => DEFAULT_COL),
    rows: Array.from({ length: rows }, () => rowHeightFor(size)),
    cells: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')),
    color,
    size,
  };
}

/** The table's full width and height, local units. */
export function tableSize(t: TableData): { w: number; h: number } {
  return { w: t.cols.reduce((a, b) => a + b, 0), h: t.rows.reduce((a, b) => a + b, 0) };
}

/** Local rectangle of a cell: x, y, width, height. */
export function cellRect(t: TableData, row: number, col: number): [number, number, number, number] {
  const x = t.cols.slice(0, col).reduce((a, b) => a + b, 0);
  const y = t.rows.slice(0, row).reduce((a, b) => a + b, 0);
  return [x, y, t.cols[col]!, t.rows[row]!];
}

/** The [row, col] under a local point; a shared border belongs to the cell after it. */
export function tableCellAt(t: TableData, x: number, y: number): [number, number] | null {
  const find = (sizes: number[], v: number) => {
    if (v < 0) return -1;
    let edge = 0;
    for (let i = 0; i < sizes.length; i++) {
      edge += sizes[i]!;
      if (v < edge) return i;
    }
    return -1;
  };
  const row = find(t.rows, y);
  const col = find(t.cols, x);
  return row < 0 || col < 0 ? null : [row, col];
}

/** The column whose right border is within slop of local x (for dragging it), or null. */
export function colBorderAt(t: TableData, x: number, slop: number): number | null {
  let edge = 0;
  for (let i = 0; i < t.cols.length; i++) {
    edge += t.cols[i]!;
    if (Math.abs(x - edge) <= slop) return i;
  }
  return null;
}

export function addRow(t: TableData, at: number): TableData {
  const rows = [...t.rows];
  rows.splice(at, 0, rowHeightFor(t.size));
  const cells = t.cells.map((r) => [...r]);
  cells.splice(
    at,
    0,
    t.cols.map(() => ''),
  );
  return { ...t, rows, cells };
}

export function addCol(t: TableData, at: number): TableData {
  const cols = [...t.cols];
  cols.splice(at, 0, DEFAULT_COL);
  return { ...t, cols, cells: t.cells.map((r) => [...r.slice(0, at), '', ...r.slice(at)]) };
}

export function resizeCol(t: TableData, i: number, w: number): TableData {
  const cols = [...t.cols];
  cols[i] = Math.max(MIN_COL, Math.round(w));
  return { ...t, cols };
}

/** Each row as tall as its longest wrapped cell, and never shorter than one line. */
export function fitRows(t: TableData, measure: (s: string) => number): TableData {
  const one = rowHeightFor(t.size);
  const rows = t.cells.map((r) =>
    Math.max(
      one,
      ...r.map((text, c) => {
        const lines = layoutText(text, t.cols[c]! - CELL_PAD * 2, measure).length;
        return Math.round(lines * t.size * LINE_HEIGHT + CELL_PAD * 2);
      }),
    ),
  );
  return { ...t, rows };
}

/** A measure for fitRows backed by a canvas, in the table's font. */
export function tableMeasure(ctx: Ctx, t: TableData): (s: string) => number {
  ctx.font = font(t.size);
  return (s) => ctx.measureText(s).width;
}

/** Grid lines and wrapped cell text, in the table's local frame. */
export function paintTable(ctx: Ctx, item: TableItem, dark: boolean): void {
  const t = item.data;
  const { w, h } = tableSize(t);
  const color = displayColor(t.color, dark);
  ctx.save();
  ctx.transform(...item.transform);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.beginPath();
  let y = 0;
  for (let r = 0; r <= t.rows.length; r++) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    y += t.rows[r] ?? 0;
  }
  let x = 0;
  for (let c = 0; c <= t.cols.length; c++) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    x += t.cols[c] ?? 0;
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.font = font(t.size);
  ctx.textBaseline = 'middle';
  const lh = t.size * LINE_HEIGHT;
  for (let r = 0; r < t.rows.length; r++)
    for (let c = 0; c < t.cols.length; c++) {
      const text = t.cells[r]?.[c];
      if (!text) continue;
      const [cx, cy, cw] = cellRect(t, r, c);
      const lines = layoutText(text, cw - CELL_PAD * 2, (s) => ctx.measureText(s).width);
      lines.forEach((l, i) => ctx.fillText(l, cx + CELL_PAD, cy + CELL_PAD + lh * (i + 0.5)));
    }
  ctx.restore();
}
