import { describe, expect, it } from 'vitest';
import { HoldDetector } from '../../src/input/hold';

const at = (x: number, y: number, t: number) => ({ x, y, p: 0.5, t });

describe('HoldDetector (start mode: the pencil ring)', () => {
  it('fires once the pen has stayed still for 450 ms', () => {
    let now = 0;
    const h = new HoldDetector({ now: () => now });
    h.down(at(10, 10, 0));
    now = 449;
    expect(h.due()).toBe(false);
    now = 450;
    expect(h.due()).toBe(true);
    expect(h.fire()).toBe(true);
    expect(h.fire()).toBe(false); // once per contact
  });

  it('never fires after the pen travels more than 6 px, even if it stops again', () => {
    let now = 0;
    const h = new HoldDetector({ now: () => now });
    h.down(at(10, 10, 0));
    h.move(at(17, 10, 100));
    now = 2000;
    expect(h.due()).toBe(false);
  });

  it('tolerates jitter inside the slop', () => {
    let now = 0;
    const h = new HoldDetector({ now: () => now });
    h.down(at(10, 10, 0));
    h.move(at(14, 13, 100)); // 5 px
    now = 450;
    expect(h.due()).toBe(true);
  });

  it('never fires after lifting', () => {
    let now = 0;
    const h = new HoldDetector({ now: () => now });
    h.down(at(10, 10, 0));
    h.up();
    now = 1000;
    expect(h.due()).toBe(false);
  });
});

describe('HoldDetector (anywhere mode: highlighter straighten)', () => {
  it('restarts the timer from wherever the pen stops', () => {
    let now = 0;
    const h = new HoldDetector({ holdMs: 400, anywhere: true, now: () => now });
    h.down(at(0, 0, 0));
    now = 300;
    h.move(at(100, 0, 300));
    now = 650;
    expect(h.due()).toBe(false);
    now = 700;
    expect(h.due()).toBe(true);
  });

  it('reports how long is left so the caller can set one timer', () => {
    let now = 0;
    const h = new HoldDetector({ holdMs: 400, anywhere: true, now: () => now });
    h.down(at(0, 0, 0));
    now = 150;
    expect(h.remaining()).toBe(250);
  });
});
