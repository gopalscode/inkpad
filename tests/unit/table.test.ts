import { describe, expect, it } from 'vitest';
import { addCol, addRow, emptyTable, fitRows, MIN_COL, resizeCol, tableCellAt } from '../../src/items/table';

const rectangular = (t: { cols: number[]; rows: number[]; cells: string[][] }) =>
  t.cells.length === t.rows.length && t.cells.every((r) => r.length === t.cols.length);

describe('tables', () => {
  const t = emptyTable(2, 3, '#000', 16);

  it('a new table is rectangular and empty', () => {
    expect(t.rows).toHaveLength(2);
    expect(t.cols).toHaveLength(3);
    expect(rectangular(t)).toBe(true);
    expect(t.cells.flat().every((c) => c === '')).toBe(true);
  });

  it('finds the cell under a point, borders included, and nothing outside', () => {
    const [c0, r0] = [t.cols[0]!, t.rows[0]!];
    expect(tableCellAt(t, 1, 1)).toEqual([0, 0]);
    expect(tableCellAt(t, c0 + 1, r0 + 1)).toEqual([1, 1]);
    expect(tableCellAt(t, c0, 1)).toEqual([0, 1]); // a shared border belongs to the cell after it
    expect(tableCellAt(t, -1, 1)).toBeNull();
    expect(tableCellAt(t, 1, t.rows[0]! + t.rows[1]! + 1)).toBeNull();
  });

  it('adds rows and columns where asked and stays rectangular', () => {
    const filled = {
      ...t,
      cells: [
        ['a', 'b', 'c'],
        ['d', 'e', 'f'],
      ],
    };
    const r = addRow(filled, 1);
    expect(r.cells.map((row) => row.join(''))).toEqual(['abc', '', 'def']);
    const c = addCol(filled, 3);
    expect(c.cells.map((row) => row.join(','))).toEqual(['a,b,c,', 'd,e,f,']);
    expect(rectangular(r) && rectangular(c)).toBe(true);
    expect(filled.cells).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]); // pure
  });

  it('resizes a column, never below the minimum', () => {
    expect(resizeCol(t, 1, 200).cols[1]).toBe(200);
    expect(resizeCol(t, 1, 3).cols[1]).toBe(MIN_COL);
  });

  it('rows grow to fit wrapped text and shrink back to their default', () => {
    const long = {
      ...t,
      cells: [
        ['word '.repeat(40), '', ''],
        ['', '', ''],
      ],
    };
    const grown = fitRows(long, (s) => s.length * 8);
    expect(grown.rows[0]).toBeGreaterThan(t.rows[0]!);
    expect(grown.rows[1]).toBe(t.rows[1]);
    expect(fitRows({ ...grown, cells: t.cells }, (s) => s.length * 8).rows).toEqual(t.rows);
  });
});
