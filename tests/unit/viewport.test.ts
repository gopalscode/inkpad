import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, pageToScreen, panBy, screenToPage, zoomAt } from '../../src/canvas/viewport';

describe('viewport', () => {
  const v = { x: 100, y: -50, zoom: 2 };

  it('screen and page coordinates round-trip', () => {
    const [px, py] = screenToPage(v, 30, 40);
    expect([px, py]).toEqual([115, -30]);
    expect(pageToScreen(v, px, py)).toEqual([30, 40]);
  });

  it('zoomAt keeps the anchor point fixed on screen', () => {
    const before = screenToPage(v, 200, 300);
    const z = zoomAt(v, 200, 300, 1.7);
    expect(z.zoom).toBeCloseTo(3.4);
    const after = screenToPage(z, 200, 300);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it('zoom clamps to 0.1..8', () => {
    expect(MIN_ZOOM).toBe(0.1);
    expect(MAX_ZOOM).toBe(8);
    expect(zoomAt(v, 0, 0, 100).zoom).toBe(8);
    expect(zoomAt(v, 0, 0, 0.0001).zoom).toBe(0.1);
  });

  it('panBy moves content with the fingers', () => {
    const p = panBy(v, 20, -10);
    expect(p).toEqual({ x: 90, y: -45, zoom: 2 });
  });
});
