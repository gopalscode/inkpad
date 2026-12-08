import type { Stroke } from '../model/types';
import { displayColor } from '../tools/palette';
import { outlinePath } from './outline';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const order = (a: Stroke, b: Stroke) =>
  (a.tool === 'highlighter' ? 0 : 1) - (b.tool === 'highlighter' ? 0 : 1) || a.z - b.z;

/** Paint committed strokes: every highlighter beneath every pen stroke, each group in z order. */
export function paintStrokes(ctx: Ctx, strokes: Stroke[], dark: boolean): void {
  for (const s of [...strokes].sort(order)) {
    ctx.globalAlpha = s.opacity;
    ctx.fillStyle = displayColor(s.color, dark);
    ctx.fill(outlinePath(s));
  }
  ctx.globalAlpha = 1;
}
