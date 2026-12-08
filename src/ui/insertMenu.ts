import type { Editor } from '../editor/editor';
import { shapeOutline } from '../items/geometry';
import { arrowHead, SHAPE_KINDS, SHAPE_LABELS } from '../items/shapes';
import type { Fill, ShapeKind } from '../items/types';
import { el, segmented } from './controls';
import { closePopover } from './popover';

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
 * The Insert popover. Choosing a shape arms the canvas: the next press and drag draws it.
 * Text, tables, diagrams and the ruler join this menu as they are built.
 */
export function insertOptions(editor: Editor): HTMLElement {
  const tools = editor.tools;
  const root = el('div', 'opts insert-menu');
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
  root.append(label, grid, el('span', 'opt-label', 'Fill'), fill);
  return root;
}
