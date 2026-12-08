import { describe, expect, it } from 'vitest';
import { straightLine } from '../../src/tools/straighten';

describe('straightLine', () => {
  it('replaces a wobbly stroke with one segment from its first point to its last', () => {
    const wobbly = [0, 0, 0.3, 0, 10, 4, 0.9, 10, 20, -3, 0.4, 20, 30, 1, 0.7, 30];
    expect(straightLine(wobbly)).toEqual([0, 0, 0.5, 0, 30, 1, 0.5, 30]);
  });

  it('keeps a single point as it is', () => {
    expect(straightLine([5, 6, 0.2, 0])).toEqual([5, 6, 0.5, 0]);
  });
});
