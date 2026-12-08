import { describe, expect, it, vi } from 'vitest';
import { paintStrokes } from '../../src/ink/paint';
import type { Stroke } from '../../src/model/types';

// happy-dom has no Path2D; paintStrokes only passes it through to ctx.fill
vi.stubGlobal(
  'Path2D',
  class {
    moveTo() {}
    quadraticCurveTo() {}
    closePath() {}
  },
);

const stroke = (id: string, tool: Stroke['tool'], z: number, color = '#2f5bd3', opacity = 1): Stroke => ({
  id,
  pageId: 'p',
  tool,
  pen: 'mono',
  color,
  size: 4,
  opacity,
  points: new Float32Array([0, 0, 0.5, 0, 20, 0, 0.5, 10]),
  bbox: [0, 0, 20, 0],
  z,
  createdAt: 0,
});

function spyCtx() {
  const calls: { color: string; alpha: number }[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    fill: vi.fn(function (this: { fillStyle: string; globalAlpha: number }) {
      calls.push({ color: this.fillStyle, alpha: this.globalAlpha });
    }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('paintStrokes', () => {
  it('paints every highlighter beneath every pen stroke, each group in z order', () => {
    const { ctx, calls } = spyCtx();
    paintStrokes(
      ctx,
      [
        stroke('pen-late', 'pen', 4, '#000004'),
        stroke('hl-late', 'highlighter', 3, '#000003', 0.35),
        stroke('pen-early', 'pen', 1, '#000001'),
        stroke('hl-early', 'highlighter', 2, '#000002', 0.35),
      ],
      false,
    );
    expect(calls.map((c) => c.color)).toEqual(['#000002', '#000003', '#000001', '#000004']);
    expect(calls[0]!.alpha).toBe(0.35);
    expect(calls[2]!.alpha).toBe(1);
  });

  it('shows default graphite ink light on dark paper and leaves other colours alone', () => {
    const { ctx, calls } = spyCtx();
    paintStrokes(ctx, [stroke('a', 'pen', 1, '#1d1b19'), stroke('b', 'pen', 2, '#d14b3c')], true);
    expect(calls.map((c) => c.color)).toEqual(['#ebe6dc', '#d14b3c']);
  });
});
