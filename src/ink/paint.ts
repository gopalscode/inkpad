import type { Stroke } from '../model/types';
import { isItem, type Element, type Item } from '../items/types';
import { shapePaths } from '../items/shapes';
import { paintText } from '../items/text';
import { paintTable } from '../items/table';
import { displayColor } from '../tools/palette';
import { outlinePath } from './outline';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How strong a 'tint' fill is: enough to read as a box, light enough to write on. */
const TINT_ALPHA = 0.2;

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
  // a see-through stroke painted just before must not fade the item
  ctx.globalAlpha = 1;
  if (item.kind === 'text') return paintText(ctx, item, dark);
  if (item.kind === 'table') return paintTable(ctx, item, dark);
  const d = item.data;
  const { outline, closed, heads } = shapePaths(d, item.w, item.h, item.transform);
  const color = displayColor(d.color, dark);
  ctx.fillStyle = color;
  if (closed && d.fill !== 'none') {
    ctx.globalAlpha = d.fill === 'tint' ? TINT_ALPHA : 1;
    ctx.fill(outline);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = d.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(outline);
  if (heads) {
    ctx.fill(heads);
    ctx.stroke(heads); // round joins soften the tip to match the line
  }
}
