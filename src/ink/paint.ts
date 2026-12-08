import type { Stroke } from '../model/types';
import { isItem, type Element, type Item } from '../items/types';
import { pagePoints, shapeOutline } from '../items/geometry';
import { displayColor } from '../tools/palette';
import { outlinePath } from './outline';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How strong a 'tint' fill is: enough to read as a box, light enough to write on. */
const TINT_ALPHA = 0.16;

const layer = (e: Element) => (!isItem(e) && e.tool === 'highlighter' ? 0 : 1);
const order = (a: Element, b: Element) => layer(a) - layer(b) || a.z - b.z;

/** Paint committed strokes: every highlighter beneath every pen stroke, each group in z order. */
export function paintStrokes(ctx: Ctx, strokes: Stroke[], dark: boolean): void {
  paintElements(ctx, strokes, dark);
}

/** Paint ink and items together: highlighters beneath everything else, then all in z order. */
export function paintElements(ctx: Ctx, elements: Element[], dark: boolean): void {
  for (const e of [...elements].sort(order)) {
    if (isItem(e)) paintItem(ctx, e, dark);
    else {
      ctx.globalAlpha = e.opacity;
      ctx.fillStyle = displayColor(e.color, dark);
      ctx.fill(outlinePath(e));
    }
  }
  ctx.globalAlpha = 1;
}

/** Paint one item. Outlines are traced in page space so a stretched box keeps an even line. */
export function paintItem(ctx: Ctx, item: Item, dark: boolean): void {
  if (item.kind !== 'shape') return; // text and tables are painted by their own layout (task 5)
  const d = item.data;
  const pts = pagePoints(item);
  const { closed } = shapeOutline(d, item.w, item.h);
  const color = displayColor(d.color, dark);
  ctx.beginPath();
  ctx.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
  if (closed) ctx.closePath();
  if (closed && d.fill !== 'none') {
    ctx.globalAlpha = d.fill === 'tint' ? TINT_ALPHA : 1;
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = d.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}
