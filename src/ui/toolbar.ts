import { createElement, Plus, Redo2, Undo2, type IconNode } from 'lucide';
import { penArt } from './penArt';
import { effect, signal, type Signal } from '../app/signal';
import type { Editor } from '../editor/editor';
import { PEN_PRESETS } from '../ink/pens';
import { displayColor } from '../tools/palette';
import { INK_TOOLS, TOOL_IDS, type InkToolId, type ToolId } from '../tools/state';
import type { SaveStatus } from '../storage/repo';
import { closePopover, openPopover, popoverAnchor } from './popover';
import { toolOptions } from './toolOptions';
import { colorPicker } from './colorPicker';
import { paperIcon, paperOptions } from './paperMenu';
import { insertOptions } from './insertMenu';

export const TOOL_LABELS: Record<ToolId, string> = {
  ballpoint: PEN_PRESETS.ballpoint.label,
  fountain: PEN_PRESETS.fountain.label,
  brush: PEN_PRESETS.brush.label,
  mono: PEN_PRESETS.mono.label,
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  lasso: 'Lasso',
  laser: 'Laser pointer',
};

/** Single-key shortcuts, as on a hardware keyboard with Notes. */
const KEYS: Record<string, ToolId> = { b: 'ballpoint', h: 'highlighter', e: 'eraser', l: 'lasso' };

const isInk = (t: ToolId): t is InkToolId => (INK_TOOLS as string[]).includes(t);
const dark = matchMedia('(prefers-color-scheme: dark)');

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

/**
 * Top bar. The centre is a tray of every tool; tapping the tool already in hand opens its options.
 * Next to it, the colour circle opens the palette for the current ink, or recolours a selection.
 */
export function mountToolbar(host: HTMLElement, editor: Editor, saveStatus: Signal<SaveStatus>): () => void {
  const { tools } = editor;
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
  const tray = document.createElement('div');
  tray.className = 'pen-tray';
  const toolButtons = new Map<ToolId, HTMLButtonElement>();
  for (const t of TOOL_IDS) {
    const b = button(TOOL_LABELS[t], penArt(t), () => pickTool(t, b), 'tb-pen');
    b.dataset.tool = t;
    b.setAttribute('aria-haspopup', 'dialog');
    toolButtons.set(t, b);
    tray.appendChild(b);
  }
  center.appendChild(tray);
  const divider = document.createElement('span');
  divider.className = 'tb-divider';
  center.appendChild(divider);

  const swatch = document.createElement('span');
  swatch.className = 'color-dot';
  const colorBtn = button('Colour', swatch, () => openColors(), 'tb-color');
  colorBtn.setAttribute('aria-haspopup', 'dialog');
  colorBtn.setAttribute('aria-expanded', 'false');
  center.appendChild(colorBtn);

  // Insert: shapes now; text, tables, diagrams and the ruler as they land
  const insertBtn = button(
    'Insert',
    icon(Plus),
    () => {
      if (editor.placing.peek()) return editor.cancelPlace();
      if (popoverAnchor() === insertBtn) closePopover();
      else openPopover(insertBtn, insertOptions(editor), 'Insert');
    },
    'tb-insert',
  );
  insertBtn.setAttribute('aria-haspopup', 'dialog');
  center.appendChild(insertBtn);

  function pickTool(t: ToolId, b: HTMLButtonElement) {
    if (tools.tool.peek() !== t) {
      closePopover();
      tools.select(t);
      return;
    }
    if (popoverAnchor() === b) closePopover();
    else openPopover(b, toolOptions(editor, t), `${TOOL_LABELS[t]} options`);
  }

  /** What the colour circle edits right now: a selection, the ink tool in hand, or nothing. */
  const colorTarget = (): InkToolId | 'selection' | null => {
    const t = tools.tool.value;
    // a selection (lassoed, or a shape just placed) takes the colour whatever tool is in hand
    if ((editor.selection.value?.count ?? 0) > 0) return 'selection';
    return isInk(t) ? t : null;
  };

  function openColors() {
    if (popoverAnchor() === colorBtn) return closePopover();
    const target = colorTarget();
    if (!target) return;
    const initial =
      target === 'selection'
        ? (editor.selectionColor() ?? tools.ink.ballpoint.peek().color)
        : tools.ink[target].peek().color;
    const picker = colorPicker(tools, initial, (c, final) => {
      // a selection is restyled once per choice, so a drag through the hues is one undo step
      if (target !== 'selection') tools.setInk(target, { color: c });
      else if (final) editor.restyleSelection({ color: c });
    });
    openPopover(colorBtn, picker, 'Colour');
  }

  const right = document.createElement('div');
  right.className = 'tb-group tb-right';
  const badge = document.createElement('span');
  badge.className = 'save-badge';
  badge.setAttribute('role', 'status');
  const zoomText = document.createElement('span');
  const zoomBtn = button('Fit ink to screen', zoomText, () => editor.fit(), 'tb-zoom');
  const undoBtn = button('Undo', icon(Undo2), () => editor.undo());
  const redoBtn = button('Redo', icon(Redo2), () => editor.redo());
  const paperBtn = button('Paper', paperIcon('dotted'), () => {
    if (popoverAnchor() === paperBtn) closePopover();
    else openPopover(paperBtn, paperOptions(editor), 'Paper');
  });
  paperBtn.setAttribute('aria-haspopup', 'dialog');
  right.append(badge, paperBtn, zoomBtn, undoBtn, redoBtn);

  bar.append(left, center, right);
  host.prepend(bar);

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    if (e.key === 'Escape' && editor.placing.peek()) return editor.cancelPlace();
    const k = e.key.toLowerCase();
    const tool = KEYS[k];
    if (tool) {
      closePopover();
      tools.select(tool);
      return;
    }
    if (k !== '[' && k !== ']') return;
    const t = tools.tool.peek();
    if (t === 'eraser') {
      const er = tools.eraser.peek();
      tools.eraser.value = { ...er, size: Math.min(64, Math.max(4, er.size + (k === ']' ? 4 : -4))) };
    } else if (isInk(t)) {
      const s = tools.ink[t].peek().size;
      tools.setInk(t, { size: Math.max(0.5, Math.round((k === ']' ? s * 1.25 : s / 1.25) * 2) / 2) });
    }
  };
  document.addEventListener('keydown', onKey);
  // the scheme as a signal, so everything that shades by theme re-renders when it flips
  const isDark = signal(dark.matches);
  const repaint = () => (isDark.value = dark.matches);
  dark.addEventListener('change', repaint);

  /** Each tool's tip shows its own colour, adapted to the theme like the ink itself. */
  function paintTips() {
    for (const t of INK_TOOLS) {
      const c = displayColor(tools.ink[t].value.color, isDark.value);
      toolButtons.get(t)!.style.setProperty('--tip', c);
    }
  }

  const stops = [
    effect(() => {
      const current = tools.tool.value;
      for (const [t, b] of toolButtons) b.setAttribute('aria-pressed', String(t === current));
    }),
    effect(paintTips),
    effect(() => {
      const target = colorTarget();
      colorBtn.disabled = !target;
      const c = !target
        ? null
        : target === 'selection'
          ? editor.selectionColor()
          : tools.ink[target].value.color;
      swatch.style.setProperty('--c', c ? displayColor(c, isDark.value) : 'transparent');
      colorBtn.dataset.target = target ?? 'none';
      colorBtn.toggleAttribute('data-mixed', target === 'selection' && !c);
      if (!target && popoverAnchor() === colorBtn) closePopover();
    }),
    effect(() => {
      paperBtn.replaceChildren(paperIcon(editor.paper.value.template));
    }),
    effect(() => {
      // armed to place: the button stays lit until the shape is drawn (or Esc / a second tap)
      insertBtn.setAttribute('aria-pressed', String(editor.placing.value !== null));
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
    closePopover();
    document.removeEventListener('keydown', onKey);
    dark.removeEventListener('change', repaint);
    bar.remove();
  };
}
