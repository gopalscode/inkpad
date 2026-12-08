import type { Editor } from '../editor/editor';
import { paintElements } from '../ink/paint';
import type { StampDef } from '../stamps/build';
import { STAMPS, stampById } from '../stamps/library';
import { el } from './controls';
import { closePopover } from './popover';

const PREVIEW_W = 64;
const PREVIEW_H = 44;
const GROUPS: StampDef['group'][] = ['Basic', 'DSA', 'Flowchart', 'Other'];

/** A small drawing of a diagram at its default settings, painted by the same code as the page. */
function preview(def: StampDef): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = devicePixelRatio || 1;
  c.width = PREVIEW_W * dpr;
  c.height = PREVIEW_H * dpr;
  c.style.width = `${PREVIEW_W}px`;
  c.style.height = `${PREVIEW_H}px`;
  c.setAttribute('aria-hidden', 'true');
  const params = Object.fromEntries(def.params.map((p) => [p.key, p.default]));
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#1c1c1e';
  const { items, w, h } = def.build(params, { color: ink, width: 2 });
  const k = Math.min((PREVIEW_W - 8) / w, (PREVIEW_H - 8) / Math.max(h, 1), 1);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.setTransform(
    dpr * k,
    0,
    0,
    dpr * k,
    dpr * (PREVIEW_W / 2 - (w * k) / 2),
    dpr * (PREVIEW_H / 2 - (h * k) / 2),
  );
  paintElements(ctx, items, false);
  return c;
}

/** A number between min and max with − and + buttons. */
function stepper(label: string, value: number, min: number, max: number, onChange: (v: number) => void) {
  const root = el('label', 'opt-row stamp-param');
  const out = el('output', '', String(value));
  const less = el('button', '', '−');
  const more = el('button', '', '+');
  const set = (v: number) => {
    value = Math.min(max, Math.max(min, v));
    out.textContent = String(value);
    less.disabled = value <= min;
    more.disabled = value >= max;
    onChange(value);
  };
  for (const [b, d, name] of [
    [less, -1, 'Fewer'],
    [more, 1, 'More'],
  ] as const) {
    b.type = 'button';
    b.setAttribute('aria-label', `${name}: ${label}`);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      set(value + d);
    });
  }
  set(value);
  const box = el('span', 'stepper');
  box.append(less, out, more);
  root.append(el('span', 'opt-label', label), box);
  return root;
}

/**
 * Diagrams by group (recent ones first). A diagram without settings arms the page at once; one
 * with settings shows them and a Place button. Then a pen press or finger tap places it.
 */
export function stampPicker(editor: Editor): HTMLElement {
  const root = el('div', 'opts stamp-picker');
  const settings = el('div', 'stamp-settings');
  settings.hidden = true;
  const grid = (defs: StampDef[]) => {
    const g = el('div', 'stamp-grid');
    for (const def of defs) {
      const b = el('button', 'stamp-choice');
      b.type = 'button';
      b.setAttribute('aria-label', def.name);
      b.title = def.name;
      b.appendChild(preview(def));
      b.addEventListener('click', () => choose(def));
      g.appendChild(b);
    }
    return g;
  };
  function choose(def: StampDef) {
    if (!def.params.length) {
      closePopover();
      return editor.beginStamp(def, {});
    }
    const params = Object.fromEntries(def.params.map((p) => [p.key, p.default]));
    const place = el('button', 'stamp-place', `Place ${def.name.toLowerCase()}`);
    place.type = 'button';
    place.addEventListener('click', () => {
      closePopover();
      editor.beginStamp(def, { ...params });
    });
    settings.replaceChildren(
      ...def.params.map((p) => stepper(p.label, p.default, p.min, p.max, (v) => (params[p.key] = v))),
      place,
    );
    settings.hidden = false;
  }
  const recent = editor.tools.stampRecents
    .peek()
    .map(stampById)
    .filter((d): d is StampDef => !!d);
  if (recent.length) root.append(el('span', 'opt-label', 'Recent'), grid(recent));
  for (const group of GROUPS)
    root.append(el('span', 'opt-label', group), grid(STAMPS.filter((s) => s.group === group)));
  root.append(settings);
  return root;
}
