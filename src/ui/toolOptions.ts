import type { Editor } from '../editor/editor';
import { displayColor } from '../tools/palette';
import { ERASER_SIZES, inkSizes, type InkToolId, type ToolId } from '../tools/state';
import { el, segmented, slider, toggle } from './controls';

const ns = 'http://www.w3.org/2000/svg';
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;

/** A short sample stroke at a given width, in the tool's colour. */
function sample(width: number, color: string, flat: boolean): SVGSVGElement {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 36 28');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '28');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M6 18 C 12 6, 22 24, 30 10');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', color);
  p.setAttribute('stroke-width', String(Math.min(Math.max(width, 1), 14)));
  p.setAttribute('stroke-linecap', flat ? 'butt' : 'round');
  svg.appendChild(p);
  return svg;
}

function inkOptions(editor: Editor, t: InkToolId): HTMLElement {
  const root = el('div', 'opts');
  const ink = editor.tools.ink[t].peek();
  const sizes = inkSizes(t);
  const color = displayColor(ink.color, dark());
  const presets = el('div', 'opt-presets');
  presets.setAttribute('role', 'radiogroup');
  presets.setAttribute('aria-label', 'Width');
  const width = slider(
    'Width',
    sizes[0]! / 2,
    sizes.at(-1)! * 2,
    0.5,
    ink.size,
    (v) => v.toFixed(1),
    (v) => {
      editor.tools.setInk(t, { size: v });
      mark(v);
    },
  );
  const buttons = sizes.map((s, i) => {
    const b = el('button', 'opt-preset');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `Width ${i + 1}`);
    b.dataset.size = String(s);
    b.appendChild(sample(s * (t === 'highlighter' ? 0.45 : 1.4), color, t === 'highlighter'));
    b.addEventListener('click', () => {
      editor.tools.setInk(t, { size: s });
      width.set(s);
      mark(s);
    });
    return b;
  });
  const mark = (v: number) =>
    buttons.forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.size) === v)));
  mark(ink.size);
  presets.append(...buttons);
  const opacity = slider(
    'Opacity',
    0.1,
    1,
    0.05,
    ink.opacity,
    (v) => `${Math.round(v * 100)}%`,
    (v) => editor.tools.setInk(t, { opacity: v }),
  );
  root.append(presets, width.root, opacity.root);
  return root;
}

function eraserOptions(editor: Editor): HTMLElement {
  const root = el('div', 'opts');
  const e = editor.tools.eraser;
  const set = (patch: Partial<ReturnType<typeof e.peek>>) => (e.value = { ...e.peek(), ...patch });
  root.appendChild(
    segmented(
      'Eraser mode',
      [
        ['partial', 'Partial'],
        ['stroke', 'Whole stroke'],
      ],
      e.peek().mode,
      (mode) => set({ mode }),
    ),
  );
  const dots = el('div', 'opt-presets');
  const size = slider(
    'Size',
    4,
    64,
    1,
    e.peek().size,
    (v) => `${v} px`,
    (v) => {
      set({ size: v });
      mark(v);
    },
  );
  const buttons = ERASER_SIZES.map((s, i) => {
    const b = el('button', 'opt-preset');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', ['Small', 'Medium', 'Large'][i]!);
    b.dataset.size = String(s);
    const dot = el('span', 'opt-dot');
    dot.style.setProperty('--d', `${Math.min(s * 0.75, 26)}px`);
    b.appendChild(dot);
    b.addEventListener('click', () => {
      set({ size: s });
      size.set(s);
      mark(s);
    });
    return b;
  });
  const mark = (v: number) =>
    buttons.forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.size) === v)));
  mark(e.peek().size);
  dots.append(...buttons);
  root.append(
    dots,
    size.root,
    toggle('Return to previous tool', e.peek().switchBack, (v) => set({ switchBack: v })),
  );
  return root;
}

export function toolOptions(editor: Editor, t: ToolId): HTMLElement {
  if (t === 'eraser') return eraserOptions(editor);
  if (t === 'lasso') {
    const root = el('div', 'opts');
    root.appendChild(
      segmented(
        'Lasso shape',
        [
          ['free', 'Freeform'],
          ['rect', 'Rectangle'],
        ],
        editor.tools.lasso.peek().mode,
        (mode) => {
          editor.tools.lasso.value = { mode };
        },
      ),
    );
    return root;
  }
  if (t === 'laser') {
    const root = el('div', 'opts');
    root.appendChild(
      slider(
        'Fades after',
        1,
        5,
        0.5,
        editor.tools.laser.peek().delayMs / 1000,
        (v) => `${v.toFixed(1)} s`,
        (v) => {
          editor.tools.laser.value = { delayMs: v * 1000 };
        },
      ).root,
    );
    return root;
  }
  return inkOptions(editor, t);
}
