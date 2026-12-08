import { displayColor } from '../tools/palette';
import type { TextData, TextItem } from './types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** System stacks (no font files): the interface face, then the platform serif and mono. */
export const FONT_STACKS: Record<TextData['font'], string> = {
  sans: "Inter, -apple-system, system-ui, 'Segoe UI', sans-serif",
  serif: "ui-serif, 'New York', Georgia, serif",
  mono: "ui-monospace, 'SF Mono', Menlo, monospace",
};
/** Line height as a multiple of the text size. */
export const LINE_HEIGHT = 1.35;
/** Space between a text box's edge and its text, local units. */
export const TEXT_PAD = 6;
export const DEFAULT_TEXT_W = 280;

/** The CSS font for text data (code is always mono). */
export function fontFor(d: Pick<TextData, 'font' | 'size' | 'bold' | 'italic' | 'code'>): string {
  const family = FONT_STACKS[d.code ? 'mono' : d.font];
  return `${d.italic ? 'italic ' : ''}${d.bold ? 600 : 400} ${d.size}px ${family}`;
}

/**
 * Lines of text wrapped to maxW. Words wrap whole; a word wider than the box breaks by character;
 * explicit newlines (and blank lines) are kept. Each word is measured once, so long text stays fast.
 */
export function layoutText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  const space = measure(' ');
  for (const para of text.split('\n')) {
    let line = '';
    let width = 0;
    let started = false; // a line can start with an empty word (a leading space)
    for (const word of para.split(' ')) {
      const w = measure(word);
      if (started && width + space + w <= maxW) {
        line += ' ' + word;
        width += space + w;
        continue;
      }
      if (started) out.push(line); // the word starts the next line
      started = true;
      if (w <= maxW) {
        [line, width] = [word, w];
        continue;
      }
      // a word too long for any line: break it where the box ends
      let piece = '';
      let pw = 0;
      for (const ch of word) {
        const cw = measure(ch);
        if (piece && pw + cw > maxW) {
          out.push(piece);
          [piece, pw] = ['', 0];
        }
        piece += ch;
        pw += cw;
      }
      [line, width] = [piece, pw];
    }
    out.push(line);
  }
  return out;
}

/** The height a text box needs for n lines. */
export function textBoxHeight(lines: number, size: number): number {
  return Math.max(1, lines) * size * LINE_HEIGHT + TEXT_PAD * 2;
}

/** Paint a text box in its own (local) frame; code gets a tinted, rounded panel behind it. */
export function paintText(ctx: Ctx, item: TextItem, dark: boolean): void {
  const d = item.data;
  ctx.save();
  ctx.transform(...item.transform);
  const color = displayColor(d.color, dark);
  if (d.code) {
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(0, 0, item.w, item.h, 8);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.font = fontFor(d);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  const lh = d.size * LINE_HEIGHT;
  const lines = layoutText(d.text, item.w - TEXT_PAD * 2, (s) => ctx.measureText(s).width);
  const centred = d.align === 'center';
  ctx.textAlign = centred ? 'center' : 'left';
  const x = centred ? item.w / 2 : TEXT_PAD;
  lines.forEach((l, i) => ctx.fillText(l, x, TEXT_PAD + lh * (i + 0.5)));
  ctx.restore();
}
