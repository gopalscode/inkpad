import { describe, expect, it } from 'vitest';
import { dragMatrix, hitHandle, ROTATE_OFFSET_PX } from '../../src/tools/selectDrag';
import { applyPoint, IDENTITY } from '../../src/model/matrix';
import type { BBox } from '../../src/model/types';

const box: BBox = [100, 100, 200, 160];
const view = { x: 0, y: 0, zoom: 1 };

describe('hitHandle', () => {
  it('finds corners within a 44 px target, the rotate knob above the top edge, and the inside', () => {
    expect(hitHandle(box, IDENTITY, view, 118, 118)).toBe('inside');
    expect(hitHandle(box, IDENTITY, view, 95, 96)).toBe('nw');
    expect(hitHandle(box, IDENTITY, view, 210, 170)).toBe('se');
    expect(hitHandle(box, IDENTITY, view, 150, 100 - ROTATE_OFFSET_PX)).toBe('rotate');
    expect(hitHandle(box, IDENTITY, view, 400, 400)).toBeNull();
  });

  it('works in screen px at any zoom', () => {
    const z2 = { x: 50, y: 50, zoom: 2 }; // page 100,100 → screen 100,100
    expect(hitHandle(box, IDENTITY, z2, 100, 100)).toBe('nw');
    expect(hitHandle(box, IDENTITY, z2, 300, 220)).toBe('se');
  });
});

describe('dragMatrix', () => {
  it('moving drags by the pointer delta', () => {
    const m = dragMatrix('inside', box, [120, 120], [150, 100]);
    expect(applyPoint(m, 100, 100)).toEqual([130, 80]);
  });

  it('a corner scales proportionally about the opposite corner', () => {
    const m = dragMatrix('se', box, [200, 160], [300, 220]); // twice as far from nw
    const nw = applyPoint(m, 100, 100);
    const se = applyPoint(m, 200, 160);
    expect(nw[0]).toBeCloseTo(100);
    expect(nw[1]).toBeCloseTo(100);
    expect(se[0]).toBeCloseTo(300);
    expect(se[1]).toBeCloseTo(220);
  });

  it('scaling never collapses or flips the selection', () => {
    const m = dragMatrix('se', box, [200, 160], [100, 100]);
    expect(m[0]).toBeGreaterThan(0.04);
  });

  it('the rotate knob turns the selection about its centre', () => {
    const m = dragMatrix('rotate', box, [150, 50], [230, 130]); // 90° clockwise around 150,130
    const p = applyPoint(m, 150, 50);
    expect(p[0]).toBeCloseTo(230);
    expect(p[1]).toBeCloseTo(130);
  });
});
