import { describe, expect, it } from 'vitest';
import { normalizePaper, paperMarks } from '../../src/canvas/paper';

const view = (zoom = 1, x = 0, y = 0) => ({ x, y, zoom });

describe('paperMarks', () => {
  it('plain paper has no marks', () => {
    const m = paperMarks('plain', view(), 400, 300);
    expect([m.dots.length, m.hLines.length, m.vLines.length]).toEqual([0, 0, 0]);
  });

  it('ruled paper has evenly spaced horizontal rules only', () => {
    const m = paperMarks('ruled', view(1.5), 400, 300);
    expect(m.vLines).toEqual([]);
    expect(m.dots).toEqual([]);
    expect(m.hLines.length).toBeGreaterThan(4);
    expect(m.hLines[1]! - m.hLines[0]!).toBeCloseTo(32 * 1.5);
  });

  it('grid paper has lines both ways, 24 units apart', () => {
    const m = paperMarks('grid', view(), 400, 300);
    expect(m.hLines[1]! - m.hLines[0]!).toBeCloseTo(24);
    expect(m.vLines[1]! - m.vLines[0]!).toBeCloseTo(24);
  });

  it('marks follow the view and never crowd under 12 px', () => {
    const a = paperMarks('ruled', view(1, 0, 10), 400, 300);
    expect(a.hLines[0]).toBeCloseTo(22); // the rule at y = 32 sits 22 px down when the view starts at 10
    const far = paperMarks('dotted', view(0.2), 400, 300);
    expect(far.step * 0.2).toBeGreaterThanOrEqual(12);
  });

  it('dotted paper puts a dot on every step in view', () => {
    const m = paperMarks('dotted', view(), 48, 48);
    expect(m.dots).toContainEqual([24, 24]);
    expect(m.dots.length).toBe(9); // 0, 24, 48 each way
  });
});

describe('normalizePaper', () => {
  it('reads the v0.1 "blank" paper as dotted, and junk as dotted', () => {
    expect(normalizePaper({ template: 'blank', color: 'theme' })).toEqual({
      template: 'dotted',
      color: 'theme',
    });
    expect(normalizePaper({ template: 'ruled', color: 'theme' }).template).toBe('ruled');
    expect(normalizePaper(null).template).toBe('dotted');
  });
});
