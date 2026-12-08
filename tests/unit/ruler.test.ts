import { describe, expect, it } from 'vitest';
import { onRuler, rulerFromTwoFingers, snapAngle, snapToRuler, type Ruler } from '../../src/tools/ruler';
import { GestureRecognizer } from '../../src/input/gestures';

const flat: Ruler = { x: 500, y: 300, angle: 0, length: 600, width: 64 };

describe('ruler', () => {
  it('projects a point near either long edge onto that edge', () => {
    expect(snapToRuler(flat, 400, 300 - 32 - 5, 10)).toEqual([400, 268]); // above the top edge
    expect(snapToRuler(flat, 450, 300 + 32 + 3, 10)).toEqual([450, 332]); // below the bottom edge
    expect(snapToRuler(flat, 400, 200, 10)).toBeNull(); // too far
  });

  it('projects onto a turned ruler', () => {
    const r: Ruler = { ...flat, angle: Math.PI / 4 };
    const [nx, ny] = [-Math.SQRT1_2, Math.SQRT1_2]; // the bottom edge's outward normal at 45°
    const p = snapToRuler(r, 500 + nx * 36, 300 + ny * 36, 10)!;
    expect(p[0]).toBeCloseTo(500 + nx * 32, 6);
    expect(p[1]).toBeCloseTo(300 + ny * 32, 6);
  });

  it('knows which points are on its body', () => {
    expect(onRuler(flat, 500, 300, 0)).toBe(true);
    expect(onRuler(flat, 500, 360, 0)).toBe(false);
    expect(onRuler(flat, 500, 360, 40)).toBe(true);
  });

  it('two fingers move it by their midpoint and turn it by their angle', () => {
    const prev: [[number, number], [number, number]] = [
      [400, 300],
      [600, 300],
    ];
    // both fingers move right 50, and the pair turns 30° about its middle
    const a = Math.PI / 6;
    const next: [[number, number], [number, number]] = [
      [550 - Math.cos(a) * 100, 300 - Math.sin(a) * 100],
      [550 + Math.cos(a) * 100, 300 + Math.sin(a) * 100],
    ];
    const r = rulerFromTwoFingers(prev, next, flat);
    expect(r.x).toBeCloseTo(550, 6);
    expect(r.y).toBeCloseTo(300, 6);
    expect(r.angle).toBeCloseTo(a, 6);
  });

  it('snaps to 0, 45 and 90 degrees within 2', () => {
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(snapAngle(deg(1.5))).toBe(0);
    expect(snapAngle(deg(46.9))).toBeCloseTo(deg(45), 9);
    expect(snapAngle(deg(-88.5))).toBeCloseTo(deg(-90), 9);
    expect(snapAngle(deg(30))).toBeCloseTo(deg(30), 9);
  });
});

describe('two-finger frames', () => {
  it('report both fingers, and flag the first frame after the fingers change', () => {
    const g = new GestureRecognizer();
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 0);
    const first = g.move(2, 220, 100, 10).find((e) => e.type === 'two');
    expect(first).toEqual({
      type: 'two',
      start: true,
      prev: [
        [100, 100],
        [200, 100],
      ],
      next: [
        [100, 100],
        [220, 100],
      ],
    });
    const second = g.move(1, 90, 100, 20).find((e) => e.type === 'two');
    expect(second && second.type === 'two' && second.start).toBe(false);
  });
});
