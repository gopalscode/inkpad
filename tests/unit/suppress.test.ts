import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { suppressSystemGestures } from '../../src/input/suppress';

let stage: HTMLElement;
let button: HTMLButtonElement;
let undo: () => void;

const fire = (target: EventTarget, type: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  stage = document.createElement('div');
  button = document.createElement('button');
  document.body.append(stage, button);
  undo = suppressSystemGestures(stage);
});

afterEach(() => {
  undo();
  document.body.replaceChildren();
});

describe('suppressSystemGestures', () => {
  // iOS runs long-press, loupe and selection recognisers on Pencil touches; each plays a haptic on
  // Apple Pencil Pro. Cancelling the native touch events stops them; pointer events still arrive.
  it.each(['touchstart', 'touchmove', 'touchend', 'contextmenu', 'selectstart', 'dblclick'])(
    'cancels %s on the drawing surface',
    (type) => {
      expect(fire(stage, type)).toBe(true);
    },
  );

  it('cancels Safari pinch-zoom of the page anywhere', () => {
    expect(fire(document, 'gesturestart')).toBe(true);
  });

  it('leaves the toolbar alone so buttons still get their click', () => {
    expect(fire(button, 'touchstart')).toBe(false);
    expect(fire(button, 'touchend')).toBe(false);
  });

  it('removes every listener when undone', () => {
    undo();
    expect(fire(stage, 'touchstart')).toBe(false);
    expect(fire(document, 'gesturestart')).toBe(false);
    undo = () => {};
  });
});
