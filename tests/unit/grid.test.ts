import { describe, expect, it } from 'vitest';
import { SpatialGrid } from '../../src/canvas/grid';

describe('SpatialGrid', () => {
  it('returns only items whose bbox overlaps the query', () => {
    const g = new SpatialGrid(256);
    g.insert('a', [0, 0, 10, 10]);
    g.insert('b', [300, 300, 310, 310]);
    g.insert('c', [-600, -600, -590, -590]);
    expect(g.query([0, 0, 100, 100])).toEqual(new Set(['a']));
    expect(g.query([-1000, -1000, 1000, 1000])).toEqual(new Set(['a', 'b', 'c']));
  });

  it('excludes items in the same cell that do not overlap', () => {
    const g = new SpatialGrid(256);
    g.insert('a', [0, 0, 10, 10]);
    expect(g.query([100, 100, 120, 120])).toEqual(new Set());
  });

  it('finds an item spanning many cells from any of them, and removes it everywhere', () => {
    const g = new SpatialGrid(256);
    g.insert('long', [0, 0, 2000, 20]);
    expect(g.query([1500, 0, 1510, 10])).toEqual(new Set(['long']));
    g.remove('long');
    expect(g.query([0, 0, 2000, 20])).toEqual(new Set());
    g.remove('missing');
  });
});
