import { createElement, Redo2, Undo2, type IconNode } from 'lucide';
import { penArt } from './penArt';
import { effect, type Signal } from '../app/signal';
import type { Editor } from '../editor/editor';
import { PEN_ORDER, PEN_PRESETS } from '../ink/pens';
import { INK_TOOLS, inkSizes, type InkToolId } from '../tools/state';
import type { PenKind } from '../model/types';
import type { SaveStatus } from '../storage/repo';

function icon(node: IconNode): SVGElement {
  return createElement(node, { width: 20, height: 20, 'stroke-width': 1.5, 'aria-hidden': 'true' });
}

function button(label: string, child: Node, onClick: () => void, extraClass = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `tb-btn ${extraClass}`.trim();
  b.setAttribute('aria-label', label);
  b.title = label;
  b.appendChild(child);
  b.addEventListener('click', onClick);
  return b;
}

/** Top bar: pens in the centre, size, undo/redo and the save state. */
export function mountToolbar(host: HTMLElement, editor: Editor, saveStatus: Signal<SaveStatus>): () => void {
  const activeInk = (): InkToolId | null => {
    const t = editor.tools.tool.value;
    return (INK_TOOLS as string[]).includes(t) ? (t as InkToolId) : null;
  };
  const bar = document.createElement('header');
  bar.className = 'toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Tools');

  const left = document.createElement('div');
  left.className = 'tb-group tb-left';
  const title = document.createElement('span');
  title.className = 'tb-title';
  title.textContent = 'My notes';
  left.appendChild(title);

  const center = document.createElement('div');
  center.className = 'tb-group tb-center';
  const penButtons = new Map<PenKind, HTMLButtonElement>();
  const tray = document.createElement('div');
  tray.className = 'pen-tray';
  center.appendChild(tray);
  for (const p of PEN_ORDER) {
    const b = button(PEN_PRESETS[p].label, penArt(p), () => editor.tools.select(p), 'tb-pen');
    b.dataset.pen = p;
    penButtons.set(p, b);
    tray.appendChild(b);
  }
  const divider = document.createElement('span');
  divider.className = 'tb-divider';
  center.appendChild(divider);

  // size: five preset dots plus a slider in a popover
  const dot = document.createElement('span');
  dot.className = 'size-dot';
  const sizeBtn = button('Pen size', dot, () => togglePopover(), 'tb-size');
  sizeBtn.setAttribute('aria-haspopup', 'true');
  sizeBtn.setAttribute('aria-expanded', 'false');
  center.appendChild(sizeBtn);

  const pop = document.createElement('div');
  pop.className = 'size-pop';
  pop.hidden = true;
  const presets = document.createElement('div');
  presets.className = 'size-presets';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.step = '0.5';
  slider.setAttribute('aria-label', 'Pen size');
  slider.addEventListener('input', () => {
    const t = activeInk();
    if (t) editor.tools.setInk(t, { size: Number(slider.value) });
  });
  pop.append(presets, slider);
  center.appendChild(pop);

  function togglePopover(force?: boolean) {
    const open = force ?? pop.hidden;
    pop.hidden = !open;
    sizeBtn.setAttribute('aria-expanded', String(open));
  }
  const closeOnOutside = (e: PointerEvent) => {
    if (!pop.hidden && !pop.contains(e.target as Node) && !sizeBtn.contains(e.target as Node))
      togglePopover(false);
  };
  document.addEventListener('pointerdown', closeOnOutside);

  const right = document.createElement('div');
  right.className = 'tb-group tb-right';
  const badge = document.createElement('span');
  badge.className = 'save-badge';
  badge.setAttribute('role', 'status');
  const zoomText = document.createElement('span');
  const zoomBtn = button('Fit ink to screen', zoomText, () => editor.fit(), 'tb-zoom');
  const undoBtn = button('Undo', icon(Undo2), () => editor.undo());
  const redoBtn = button('Redo', icon(Redo2), () => editor.redo());
  right.append(badge, zoomBtn, undoBtn, redoBtn);

  bar.append(left, center, right);
  host.prepend(bar);

  const stops = [
    effect(() => {
      const current = editor.tools.tool.value;
      for (const [p, b] of penButtons) b.setAttribute('aria-pressed', String(p === current));
      const ink = activeInk();
      sizeBtn.hidden = !ink;
      if (!ink) return;
      const sizes = inkSizes(ink);
      slider.min = String(sizes[0]! / 2);
      slider.max = String(sizes.at(-1)! * 2);
      presets.replaceChildren(
        ...sizes.map((s, i) => {
          const d = document.createElement('span');
          d.className = 'size-dot';
          d.style.setProperty('--d', `${Math.min(4 + s * 1.6, 26)}px`);
          const b = button(`Size ${i + 1}`, d, () => {
            editor.tools.setInk(ink, { size: s });
            togglePopover(false);
          });
          b.dataset.size = String(s);
          return b;
        }),
      );
    }),
    effect(() => {
      const ink = activeInk();
      if (!ink) return;
      const s = editor.tools.ink[ink].value.size;
      slider.value = String(s);
      dot.style.setProperty('--d', `${Math.min(4 + s * 1.6, 26)}px`);
      for (const b of presets.querySelectorAll<HTMLButtonElement>('button'))
        b.setAttribute('aria-pressed', String(Number(b.dataset.size) === s));
    }),
    effect(() => {
      zoomText.textContent = `${Math.round(editor.zoom.value * 100)}%`;
    }),
    effect(() => {
      undoBtn.disabled = !editor.canUndo.value;
      redoBtn.disabled = !editor.canRedo.value;
    }),
    effect(() => {
      const st = saveStatus.value;
      badge.textContent = st === 'error' ? 'Not saved' : '';
      badge.dataset.state = st;
    }),
  ];

  return () => {
    stops.forEach((s) => s());
    document.removeEventListener('pointerdown', closeOnOutside);
    bar.remove();
  };
}
