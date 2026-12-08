import type { Editor } from '../editor/editor';
import { shapeOutline } from '../items/geometry';
import { arrowHead, SHAPE_KINDS, SHAPE_LABELS } from '../items/shapes';
import type { Fill, ShapeKind } from '../items/types';
import { el, segmented } from './controls';
import { closePopover } from './popover';
import { MAX_COLS, MAX_ROWS } from '../items/table';
import { createElement, Network, Ruler, Table2, Type, type IconNode } from 'lucide';
import { stampPicker } from './stampPicker';

const icon = (node: IconNode) =>
  createElement(node, { width: 18, height: 18, 'stroke-width': 1.5, 'aria-hidden': 'true' });

/** A number between min and max with − and + buttons. */
function stepper(label: string, value: number, min: number, max: number, onChange: (v: number) => void) {
  const root = el('span', 'stepper');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);
  const out = el('output', '', String(value));
  out.setAttribute('aria-live', 'polite');
  const step = (d: number) => {
    value = Math.min(max, Math.max(min, value + d));
    out.textContent = String(value);
    less.disabled = value <= min;
    more.disabled = value >= max;
    onChange(value);
  };
  const less = el('button', '', '−');
  const more = el('button', '', '+');
  for (const [b, d, name] of [
    [less, -1, 'Fewer'],
    [more, 1, 'More'],
  ] as const) {
    b.type = 'button';
    b.setAttribute('aria-label', `${name} ${label.toLowerCase()}`);
    b.addEventListener('click', () => step(d));
  }
  step(0);
  root.append(less, out, more);
  return root;
}

const ns = 'http://www.w3.org/2000/svg';
const [ICON_W, ICON_H, PAD] = [22, 16, 3];

/** A small drawing of a shape kind, from the same outline the canvas paints. */
export function shapeIcon(kind: ShapeKind): SVGSVGElement {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${ICON_W + PAD * 2} ${ICON_H + PAD * 2}`);
  svg.setAttribute('width', String(ICON_W + PAD * 2));
  svg.setAttribute('height', String(ICON_H + PAD * 2));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('shape-icon');
  const isLine = kind === 'line' || kind === 'arrow' || kind === 'double-arrow';
  const { pts, closed } = shapeOutline(
    { shape: kind, color: '', width: 1.5, fill: 'none', points: isLine ? [0, ICON_H, ICON_W, 0] : undefined },
    ICON_W,
    ICON_H,
  );
  const at = (i: number) => `${(pts[i]! + PAD).toFixed(2)} ${(pts[i + 1]! + PAD).toFixed(2)}`;
  let d = `M${at(0)}`;
  for (let i = 2; i < pts.length; i += 2) d += `L${at(i)}`;
  if (closed) d += 'Z';
  const heads: number[][] = [];
  if (kind !== 'line' && isLine) heads.push(arrowHead(0, ICON_H, ICON_W, 0, 1.5));
  if (kind === 'double-arrow') heads.push(arrowHead(ICON_W, 0, 0, ICON_H, 1.5));
  for (const h of heads) {
    const p = (i: number) => `${(h[i]! + PAD).toFixed(2)} ${(h[i + 1]! + PAD).toFixed(2)}`;
    d += `M${p(0)}L${p(2)}L${p(4)}Z`;
  }
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  return svg;
}

/**
 * The Insert popover: a text box, a table (rows × columns), or a shape. Choosing one arms the
 * canvas: the next pen press (or finger tap) places it. The ruler shows or hides at once.
 */
export function insertOptions(editor: Editor): HTMLElement {
  const tools = editor.tools;
  const root = el('div', 'opts insert-menu');
  const textBtn = el('button', 'insert-row', 'Text');
  textBtn.type = 'button';
  textBtn.prepend(icon(Type));
  textBtn.addEventListener('click', () => {
    closePopover();
    editor.beginPlace('text');
  });

  // a table: rows × columns, then tap where it goes
  const size = { rows: 3, cols: 3 };
  const tableRow = el('div', 'insert-table');
  const tableBtn = el('button', 'insert-row', 'Table');
  tableBtn.type = 'button';
  tableBtn.prepend(icon(Table2));
  tableBtn.addEventListener('click', () => {
    closePopover();
    editor.beginPlace('table', { ...size });
  });
  tableRow.append(
    tableBtn,
    stepper('Rows', size.rows, 1, MAX_ROWS, (v) => (size.rows = v)),
    el('span', 'insert-times', '×'),
    stepper('Columns', size.cols, 1, MAX_COLS, (v) => (size.cols = v)),
  );

  const rulerBtn = el('button', 'insert-row', 'Ruler');
  rulerBtn.type = 'button';
  rulerBtn.prepend(icon(Ruler));
  rulerBtn.setAttribute('aria-pressed', String(editor.ruler.peek() !== null));
  rulerBtn.addEventListener('click', () => {
    closePopover();
    editor.toggleRuler();
  });

  const diagramsBtn = el('button', 'insert-row', 'Diagrams');
  diagramsBtn.type = 'button';
  diagramsBtn.prepend(icon(Network));
  // the picker takes the menu's place in the same popover
  diagramsBtn.addEventListener('click', () => root.replaceChildren(stampPicker(editor)));

  const label = el('span', 'opt-label', 'Shapes');
  const grid = el('div', 'shape-choices');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Shapes');
  for (const kind of SHAPE_KINDS) {
    const b = el('button', 'shape-choice');
    b.type = 'button';
    b.setAttribute('aria-label', SHAPE_LABELS[kind]);
    b.title = SHAPE_LABELS[kind];
    b.toggleAttribute('data-current', tools.shape.peek().kind === kind);
    b.appendChild(shapeIcon(kind));
    b.addEventListener('click', () => {
      tools.shape.value = { ...tools.shape.peek(), kind };
      closePopover();
      editor.beginPlace('shape');
    });
    grid.appendChild(b);
  }
  const fill = segmented<Fill>(
    'Fill',
    [
      ['none', 'None'],
      ['solid', 'Solid'],
      ['tint', 'Tint'],
    ],
    tools.shape.peek().fill,
    (f) => (tools.shape.value = { ...tools.shape.peek(), fill: f }),
  );
  root.append(textBtn, tableRow, diagramsBtn, rulerBtn, label, grid, el('span', 'opt-label', 'Fill'), fill);
  return root;
}
