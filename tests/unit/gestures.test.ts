import { describe, expect, it } from 'vitest';
import { GestureRecognizer, type GestureEvent } from '../../src/input/gestures';

function tap(g: GestureRecognizer, fingers: number, t0: number, dur = 100): GestureEvent[] {
  const out: GestureEvent[] = [];
  for (let i = 0; i < fingers; i++) g.down(i, 100 + i * 50, 100, t0);
  for (let i = 0; i < fingers; i++) out.push(...g.up(i, t0 + dur));
  return out;
}

describe('GestureRecognizer', () => {
  it('two-finger quick tap is undo', () => {
    expect(tap(new GestureRecognizer(), 2, 0)).toEqual([{ type: 'undo' }]);
  });

  it('three-finger quick tap is redo', () => {
    expect(tap(new GestureRecognizer(), 3, 0)).toEqual([{ type: 'redo' }]);
  });

  it('a slow tap does nothing', () => {
    expect(tap(new GestureRecognizer(), 2, 0, 300)).toEqual([]);
  });

  it('a one-finger tap is a tap where the finger went down', () => {
    expect(tap(new GestureRecognizer(), 1, 0)).toEqual([{ type: 'tap', x: 100, y: 100 }]);
  });

  it('a one-finger touch that moves or lingers is not a tap', () => {
    const g = new GestureRecognizer();
    g.down(0, 100, 100, 0);
    g.move(0, 130, 100, 50);
    expect(g.up(0, 100)).toEqual([]);
    expect(tap(new GestureRecognizer(), 1, 0, 400)).toEqual([]);
  });

  it('a two-finger double tap is undo then fit (the editor reverts that undo), never a second undo', () => {
    const g = new GestureRecognizer();
    expect([...tap(g, 2, 0), ...tap(g, 2, 250)]).toEqual([{ type: 'undo' }, { type: 'fit' }]);
  });

  it('fingers moving apart pinch around their centroid, and the tap is cancelled', () => {
    const g = new GestureRecognizer();
    g.down(0, 100, 100, 0);
    g.down(1, 200, 100, 0);
    const ev = [...g.move(0, 50, 100, 16), ...g.move(1, 250, 100, 16)];
    const pinches = ev.filter((e) => e.type === 'pinch');
    expect(pinches.length).toBeGreaterThan(0);
    const total = pinches.reduce((f, e) => f * (e.type === 'pinch' ? e.factor : 1), 1);
    expect(total).toBeCloseTo(2);
    expect(pinches.at(-1)).toMatchObject({ cx: 150, cy: 100 });
    expect([...g.up(0, 50), ...g.up(1, 50)]).toEqual([]);
  });

  it('parallel two-finger drag pans by the centroid delta', () => {
    const g = new GestureRecognizer();
    g.down(0, 100, 100, 0);
    g.down(1, 200, 100, 0);
    const ev = [...g.move(0, 100, 140, 16), ...g.move(1, 200, 140, 16)];
    const pan = ev.filter((e) => e.type === 'pan').reduce((s, e) => s + (e.type === 'pan' ? e.dy : 0), 0);
    expect(pan).toBeCloseTo(40);
  });

  it('small jitter under 10px still counts as a tap', () => {
    const g = new GestureRecognizer();
    g.down(0, 100, 100, 0);
    g.down(1, 200, 100, 0);
    g.move(0, 104, 103, 30);
    expect([...g.up(0, 80), ...g.up(1, 80)]).toEqual([{ type: 'undo' }]);
  });

  it('cancel drops a finger without emitting', () => {
    const g = new GestureRecognizer();
    g.down(0, 100, 100, 0);
    g.down(1, 200, 100, 0);
    g.cancel(0);
    g.cancel(1);
    expect(tap(g, 2, 1000)).toEqual([{ type: 'undo' }]);
  });
});
