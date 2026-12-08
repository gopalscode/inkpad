import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PointerRouter, type RouterHandlers } from '../../src/input/router';

let el: HTMLElement;
let h: { [K in keyof RouterHandlers]: ReturnType<typeof vi.fn> };
let router: PointerRouter;
let finger = false;
let clock = 0;

function fire(type: string, init: PointerEventInit) {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, ...init }));
}
const pen = (type: string, x = 10, y = 10, pressure = 0.5) =>
  fire(type, {
    pointerType: 'pen',
    pointerId: 1,
    clientX: x,
    clientY: y,
    pressure,
    buttons: type === 'pointerup' ? 0 : 1,
  });
const touch = (type: string, id: number, x = 50, y = 50, size = 10) =>
  fire(type, {
    pointerType: 'touch',
    pointerId: id,
    clientX: x,
    clientY: y,
    pressure: 0.5,
    width: size,
    height: size,
  });
function twoFingerTap() {
  touch('pointerdown', 7);
  touch('pointerdown', 8, 90, 50);
  touch('pointerup', 7);
  touch('pointerup', 8);
}

beforeEach(() => {
  el = document.createElement('div');
  document.body.appendChild(el);
  finger = false;
  h = {
    strokeStart: vi.fn(),
    strokeMove: vi.fn(),
    strokeEnd: vi.fn(),
    strokeCancel: vi.fn(),
    gesture: vi.fn(),
    hover: vi.fn(),
  };
  clock = 10_000;
  router = new PointerRouter(el, h as unknown as RouterHandlers, {
    drawWithFinger: () => finger,
    now: () => clock,
  });
});
afterEach(() => {
  router.destroy();
  el.remove();
});

describe('PointerRouter', () => {
  it('a hovering pencil reports where it is, and null when it leaves', () => {
    fire('pointermove', { pointerType: 'pen', pointerId: 1, clientX: 30, clientY: 40, buttons: 0 });
    expect(h.hover).toHaveBeenLastCalledWith(expect.objectContaining({ x: 30, y: 40 }));
    fire('pointerleave', { pointerType: 'pen', pointerId: 1, clientX: 30, clientY: 40, buttons: 0 });
    expect(h.hover).toHaveBeenLastCalledWith(null);
  });

  it('hover stops while drawing and a mouse never hovers', () => {
    pen('pointerdown');
    expect(h.hover).toHaveBeenLastCalledWith(null);
    vi.mocked(h.hover!).mockClear();
    pen('pointermove', 20, 20);
    fire('pointermove', { pointerType: 'mouse', pointerId: 3, clientX: 5, clientY: 5, buttons: 0 });
    expect(h.hover).not.toHaveBeenCalled();
  });

  it('pen draws a stroke', () => {
    pen('pointerdown');
    pen('pointermove', 20, 20, 0.8);
    pen('pointerup', 20, 20);
    expect(h.strokeStart).toHaveBeenCalledTimes(1);
    expect(h.strokeMove).toHaveBeenCalled();
    expect(h.strokeMove.mock.calls[0]![0][0]).toMatchObject({ x: 20, y: 20, p: 0.8 });
    expect(h.strokeEnd).toHaveBeenCalledTimes(1);
  });

  it('treats a zero pen pressure as 0.5', () => {
    pen('pointerdown', 10, 10, 0);
    expect(h.strokeStart.mock.calls[0]![0]).toMatchObject({ p: 0.5 });
  });

  it('ignores touches entirely while the pen is down (palm rejection)', () => {
    pen('pointerdown');
    touch('pointerdown', 7);
    touch('pointerdown', 8, 90, 50);
    touch('pointerup', 7);
    touch('pointerup', 8);
    pen('pointerup');
    expect(h.strokeStart).toHaveBeenCalledTimes(1);
    expect(h.gesture).not.toHaveBeenCalled();
    expect(h.strokeCancel).not.toHaveBeenCalled();
  });

  it('a lone touch does not draw when finger drawing is off', () => {
    touch('pointerdown', 7);
    touch('pointermove', 7, 80, 80);
    touch('pointerup', 7);
    expect(h.strokeStart).not.toHaveBeenCalled();
  });

  it('a lone touch draws when finger drawing is on', () => {
    finger = true;
    touch('pointerdown', 7);
    touch('pointerup', 7);
    expect(h.strokeStart).toHaveBeenCalledTimes(1);
    expect(h.strokeEnd).toHaveBeenCalledTimes(1);
  });

  it('a second finger turns a finger stroke into a gesture', () => {
    finger = true;
    touch('pointerdown', 7);
    touch('pointerdown', 8, 90, 50);
    expect(h.strokeCancel).toHaveBeenCalledTimes(1);
  });

  it('pointercancel mid-stroke cancels the stroke once', () => {
    pen('pointerdown');
    fire('pointercancel', { pointerType: 'pen', pointerId: 1 });
    pen('pointerup');
    expect(h.strokeCancel).toHaveBeenCalledTimes(1);
    expect(h.strokeEnd).not.toHaveBeenCalled();
  });

  it('pen hover (no buttons) does not draw', () => {
    fire('pointermove', { pointerType: 'pen', pointerId: 1, clientX: 5, clientY: 5, buttons: 0 });
    expect(h.strokeStart).not.toHaveBeenCalled();
    expect(h.strokeMove).not.toHaveBeenCalled();
  });

  it('a palm landing right after the pen lifts does not undo', () => {
    pen('pointerdown');
    pen('pointerup');
    clock += 200;
    twoFingerTap();
    expect(h.gesture).not.toHaveBeenCalled();
    clock += 1000;
    twoFingerTap();
    expect(h.gesture).toHaveBeenCalledWith({ type: 'undo' });
  });

  it('ignores large contacts (a palm) entirely', () => {
    touch('pointerdown', 7, 50, 50, 60);
    touch('pointerdown', 8, 90, 50, 60);
    touch('pointerup', 7);
    touch('pointerup', 8);
    expect(h.gesture).not.toHaveBeenCalled();
  });

  it('reset() cancels a stroke that never got its pointerup and frees gestures again', () => {
    pen('pointerdown');
    router.reset();
    expect(h.strokeCancel).toHaveBeenCalledTimes(1);
    clock += 1000;
    twoFingerTap();
    expect(h.gesture).toHaveBeenCalledWith({ type: 'undo' });
  });

  it('two-finger tap reaches the gesture handler as undo', () => {
    touch('pointerdown', 7);
    touch('pointerdown', 8, 90, 50);
    touch('pointerup', 7);
    touch('pointerup', 8);
    expect(h.gesture).toHaveBeenCalledWith({ type: 'undo' });
  });
});

describe('PointerRouter hold', () => {
  let session: {
    move: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  };
  let hold: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    router.destroy();
    session = { move: vi.fn(), end: vi.fn(), cancel: vi.fn() };
    hold = vi.fn(() => session);
    router = new PointerRouter(el, { ...h, hold } as unknown as RouterHandlers, {
      drawWithFinger: () => finger,
      now: () => clock,
    });
  });
  afterEach(() => vi.useRealTimers());

  const wait = (ms: number) => {
    clock += ms;
    vi.advanceTimersByTime(ms);
  };

  it('a pen held still for 450 ms hands the rest of the contact to the hold session', () => {
    pen('pointerdown', 100, 100);
    pen('pointermove', 103, 102);
    wait(440);
    expect(hold).not.toHaveBeenCalled();
    wait(20);
    expect(hold).toHaveBeenCalledOnce();
    expect(hold).toHaveBeenCalledWith(expect.objectContaining({ x: 100, y: 100 }));
    h.strokeMove.mockClear();
    pen('pointermove', 160, 100);
    pen('pointerup', 160, 100);
    expect(session.move).toHaveBeenCalledWith(expect.objectContaining({ x: 160, y: 100 }));
    expect(session.end).toHaveBeenCalledWith(expect.objectContaining({ x: 160, y: 100 }));
    expect(h.strokeMove).not.toHaveBeenCalled();
    expect(h.strokeEnd).not.toHaveBeenCalled();
  });

  it('moving more than 6 px, or lifting, before 450 ms never fires', () => {
    pen('pointerdown', 100, 100);
    pen('pointermove', 108, 100);
    pen('pointermove', 100, 100);
    wait(600);
    pen('pointerup', 100, 100);
    pen('pointerdown', 100, 100);
    wait(200);
    pen('pointerup', 100, 100);
    wait(600);
    expect(hold).not.toHaveBeenCalled();
    expect(h.strokeEnd).toHaveBeenCalledTimes(2);
  });

  it('when the handler declines, the stroke carries on as normal', () => {
    hold.mockReturnValue(null);
    pen('pointerdown', 100, 100);
    wait(500);
    expect(hold).toHaveBeenCalledOnce();
    pen('pointermove', 150, 100);
    pen('pointerup', 150, 100);
    expect(h.strokeMove).toHaveBeenCalled();
    expect(h.strokeEnd).toHaveBeenCalledOnce();
  });

  it('a cancelled contact cancels the hold session instead of picking', () => {
    pen('pointerdown', 100, 100);
    wait(500);
    pen('pointermove', 160, 100);
    pen('pointercancel', 160, 100);
    expect(session.cancel).toHaveBeenCalledOnce();
    expect(session.end).not.toHaveBeenCalled();
    expect(h.strokeCancel).not.toHaveBeenCalled();
  });
});
