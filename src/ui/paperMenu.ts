import type { Editor } from '../editor/editor';
import { PAPER_TEMPLATES, type PaperTemplate } from '../canvas/paper';
import { el } from './controls';

const ns = 'http://www.w3.org/2000/svg';
const NAMES: Record<PaperTemplate, string> = {
  plain: 'Plain',
  dotted: 'Dotted',
  ruled: 'Ruled',
  grid: 'Grid',
};

/** A small sheet drawn in the given paper style. */
export function paperIcon(t: PaperTemplate, size = 20): SVGSVGElement {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(Math.round(size * 1.2)));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('paper-icon');
  const sheet = document.createElementNS(ns, 'rect');
  Object.entries({ x: 1.5, y: 1.5, width: 17, height: 21, rx: 2.5, class: 'sheet' }).forEach(([k, v]) =>
    sheet.setAttribute(k, String(v)),
  );
  svg.appendChild(sheet);
  const marks = document.createElementNS(ns, 'path');
  marks.setAttribute('class', t === 'dotted' ? 'dots' : 'rules');
  let d = '';
  if (t === 'ruled') for (let y = 7; y <= 19; y += 4) d += `M4 ${y}H16`;
  if (t === 'grid') {
    for (let y = 6; y <= 18; y += 4) d += `M3 ${y}H17`;
    for (let x = 6; x <= 14; x += 4) d += `M${x} 3V21`;
  }
  if (t === 'dotted') for (let y = 6; y <= 18; y += 4) for (let x = 6; x <= 14; x += 4) d += `M${x} ${y}h0`;
  marks.setAttribute('d', d);
  svg.appendChild(marks);
  return svg;
}

/** The paper popover: four drawn choices; a choice saves at once. */
export function paperOptions(editor: Editor): HTMLElement {
  const root = el('div', 'opts');
  const row = el('div', 'paper-choices');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', 'Paper');
  const buttons = PAPER_TEMPLATES.map((t) => {
    const b = el('button', 'paper-choice');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.template = t;
    b.append(paperIcon(t, 36), el('span', '', NAMES[t]));
    b.addEventListener('click', () => {
      editor.setPaper({ template: t, color: 'theme' });
      mark();
    });
    return b;
  });
  const mark = () => {
    const cur = editor.paper.peek().template;
    buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.template === cur)));
  };
  mark();
  row.append(...buttons);
  root.appendChild(row);
  return root;
}
