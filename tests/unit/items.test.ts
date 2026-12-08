import { describe, expect, it } from 'vitest';
import { isItem } from '../../src/items/types';
import { rect } from './fixtures';
import { itemBBox, itemCorners, itemHit } from '../../src/items/geometry';
import { IDENTITY, rotateAbout } from '../../src/model/matrix';
import { invert } from '../../src/model/history';
import { applyMatrix } from '../../src/tools/transform';
import { selectByLasso } from '../../src/tools/lasso';
import { EraseSession } from '../../src/tools/eraser';
import { paintElements } from '../../src/ink/paint';
import { hline } from './fixtures';

describe('item geometry', () => {
  it('the box of a 100 × 50 item turned 90° about its centre is 50 × 100', () => {
    const b = itemBBox(rect('r', rotateAbout(Math.PI / 2, 50, 25)));
    expect(b[2] - b[0]).toBeCloseTo(50 + 2, 1); // plus the line width
    expect(b[3] - b[1]).toBeCloseTo(100 + 2, 1);
  });

  it('corners follow the transform', () => {
    const c = itemCorners(rect('r', [1, 0, 0, 1, 10, 20]));
    expect(c[0]).toEqual([10, 20]);
    expect(c[2]).toEqual([110, 70]);
  });

  it('an outline-only rect is hit on its edges, not in its middle or outside', () => {
    const r = rect('r');
    expect(itemHit(r, 100, 25, 3)).toBe(true);
    expect(itemHit(r, 50, 25, 3)).toBe(false);
    expect(itemHit(r, 140, 25, 3)).toBe(false);
  });

  it('a filled rect is hit inside too', () => {
    expect(itemHit(rect('r', IDENTITY, 'solid'), 50, 25, 3)).toBe(true);
  });

  it('hit testing uses the rotated shape, not the unrotated box', () => {
    const turned = rect('r', rotateAbout(Math.PI / 2, 50, 25));
    // the rotated rect spans x 25..75, y -25..75: the old corner (0, 0) is now outside it
    expect(itemHit(turned, 2, 2, 3)).toBe(false);
    expect(itemHit(turned, 25, 50, 3)).toBe(true); // a long edge, after turning
  });

  it('isItem tells items from strokes', () => {
    expect(isItem(rect('r'))).toBe(true);
    expect(isItem({ id: 's', tool: 'pen' } as never)).toBe(false);
  });

  it('moving an item composes onto its transform and refreshes its box', () => {
    const moved = applyMatrix(rect('r'), [1, 0, 0, 1, 30, 40]);
    expect(moved.transform).toEqual([1, 0, 0, 1, 30, 40]);
    expect(moved.bbox[0]).toBeCloseTo(29);
  });

  it('undo of adding an item removes it, and a colour change inverts', () => {
    const r = rect('r');
    expect(invert({ type: 'add', strokes: [r] })).toEqual({ type: 'remove', strokes: [r] });
    expect(
      invert({ type: 'style', ids: ['r'], before: [{ color: '#111' }], after: [{ color: '#d14b3c' }] }),
    ).toEqual({
      type: 'style',
      ids: ['r'],
      before: [{ color: '#d14b3c' }],
      after: [{ color: '#111' }],
    });
  });
});

describe('items with the lasso and the eraser', () => {
  const square = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];

  it('a lasso around most of an item selects it', () => {
    // covers three corners (0,0) (100,0) (100,50) and the centre, not (0,50)
    const tri = [-10, -10, 120, -10, 120, 70, 10, 70, -10, 40];
    expect(selectByLasso([rect('r')], tri)).toEqual(['r']);
  });

  it('a lasso over only one corner leaves the item alone', () => {
    expect(selectByLasso([rect('r')], square(80, 30, 140, 80))).toEqual([]);
  });

  it('a lasso picks strokes and items together', () => {
    const s = { ...hline('s'), points: new Float32Array([10, 10, 0.5, 0, 20, 10, 0.5, 0]) };
    s.bbox = [10, 10, 20, 10];
    expect(selectByLasso([rect('r'), s], square(-20, -20, 140, 90)).sort()).toEqual(['r', 's']);
  });

  it('the eraser removes a touched item whole in either mode, and undo brings it back', () => {
    for (const mode of ['stroke', 'partial'] as const) {
      const r = rect('r');
      const e = new EraseSession(mode, 3);
      const d = e.step([100, 25, 100, 25], [r]);
      expect(d.removed).toEqual([r]);
      expect(d.added).toEqual([]);
      const cmd = e.finish();
      expect(cmd).toEqual({ type: 'replace', removed: [r], added: [] });
    }
  });

  it('the eraser passing inside an unfilled box leaves it', () => {
    const e = new EraseSession('stroke', 3);
    expect(e.step([50, 25, 51, 25], [rect('r')]).removed).toEqual([]);
  });
});

describe('painting elements', () => {
  // the canvas is faked; strokes only need a path object to hand to fill()
  globalThis.Path2D ??= class {
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() {}
    bezierCurveTo() {}
    closePath() {}
  } as unknown as typeof Path2D;

  it('paints highlighters first, then everything else by z', () => {
    const calls: string[] = [];
    const ctx = {
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: '',
      lineJoin: '',
      fill: () => calls.push('fill'),
      stroke: () => calls.push('stroke'),
      save() {},
      restore() {},
      setTransform() {},
      transform() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      ellipse() {},
      roundRect() {},
      rect() {},
      fillText() {},
      measureText: () => ({ width: 10 }),
      font: '',
      textBaseline: '',
    };
    const hl = { ...hline('h'), tool: 'highlighter' as const, z: 9 };
    const pen = { ...hline('p'), z: 7 };
    const box = { ...rect('r'), z: 5 };
    paintElements(ctx as unknown as CanvasRenderingContext2D, [pen, box, hl], false);
    // highlighter (fill), then the box (stroke, z 5), then the pen (fill, z 7)
    expect(calls).toEqual(['fill', 'stroke', 'fill']);
  });

  it('text painted after a see-through highlighter is drawn fully opaque', () => {
    const alphas: number[] = [];
    const ctx = {
      globalAlpha: 1,
      fillStyle: '',
      font: '',
      textBaseline: '',
      textAlign: '',
      fill() {},
      save() {},
      restore() {},
      transform() {},
      fillText() {
        alphas.push(ctx.globalAlpha);
      },
      measureText: () => ({ width: 10 }),
    };
    const hl = { ...hline('h'), tool: 'highlighter' as const, opacity: 0.35, z: 1 };
    const note = {
      ...rect('t'),
      kind: 'text' as const,
      z: 2,
      data: {
        text: 'two pointers',
        font: 'sans' as const,
        size: 16,
        color: '#1d1b19',
        bold: false,
        italic: false,
        code: false,
      },
    };
    paintElements(ctx as unknown as CanvasRenderingContext2D, [note, hl], false);
    expect(alphas.length).toBeGreaterThan(0);
    expect(alphas.every((a) => a === 1)).toBe(true);
  });
});
