import type { ToolState } from '../tools/state';
import { displayColor, hexToHsb, hsbToHex, isHex, PALETTE, pushRecent } from '../tools/palette';
import { el } from './controls';

const NAMES: Record<string, string> = {
  '#1d1b19': 'Graphite',
  '#f4f1ea': 'Chalk',
  '#8a8379': 'Stone',
  '#2f5bd3': 'Ink blue',
  '#1b8a9e': 'Teal',
  '#2e8b57': 'Green',
  '#8fb339': 'Moss',
  '#e0a04a': 'Amber',
  '#e8762d': 'Orange',
  '#d14b3c': 'Red',
  '#c2477f': 'Rose',
  '#7a4fc9': 'Violet',
};

/** Swatches show colours as the canvas will: default ink turns light in dark mode. */
const shown = (c: string) => displayColor(c, matchMedia('(prefers-color-scheme: dark)').matches);

/** Drag inside an element; reports the pointer as 0..1 fractions of its box. */
function draggable(area: HTMLElement, onMove: (fx: number, fy: number) => void, onEnd: () => void): void {
  const at = (e: PointerEvent) => {
    const r = area.getBoundingClientRect();
    onMove(
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    );
  };
  area.addEventListener('pointerdown', (e) => {
    try {
      area.setPointerCapture(e.pointerId);
    } catch {
      // an unknown pointer (synthetic events) still drags, just without capture
    }
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => {
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerup', up);
      area.removeEventListener('pointercancel', up);
      onEnd();
    };
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', up);
  });
}

/**
 * Palette panel: 12 swatches, recent colours, favourites (+ adds the current one) and a custom
 * colour from a saturation/brightness square, a hue strip and a hex field. Every choice goes
 * through onPick: final is false for the colours passed through mid-drag, true once the choice is
 * made (a tap, a hex, or the drag's end), which is also when it joins the recents.
 */
export function colorPicker(
  tools: ToolState,
  initial: string,
  onPick: (c: string, final: boolean) => void,
): HTMLElement {
  const root = el('div', 'picker');
  let color = initial.toLowerCase();
  let hsb = hexToHsb(color);

  const swatch = (c: string, label = NAMES[c] ?? c.toUpperCase()) => {
    const b = el('button', 'swatch');
    b.type = 'button';
    b.dataset.color = c;
    b.setAttribute('aria-label', label);
    b.style.setProperty('--c', shown(c));
    b.addEventListener('click', () => choose(c, true));
    return b;
  };
  const grid = el('div', 'swatches');
  grid.append(...PALETTE.map((c) => swatch(c)));

  const recentRow = el('div', 'swatch-row');
  const recentLabel = el('span', 'picker-label', 'Recent');
  const favRow = el('div', 'swatch-row');
  const addFav = el('button', 'swatch swatch-add', '+');
  addFav.type = 'button';
  addFav.setAttribute('aria-label', 'Add to favourites');
  addFav.addEventListener('click', () => {
    if (!tools.favourites.peek().includes(color))
      tools.favourites.value = [...tools.favourites.peek(), color].slice(-8);
    renderRows();
  });
  const renderRows = () => {
    const recents = tools.recents.peek();
    recentRow.replaceChildren(...recents.map((c) => swatch(c)));
    recentRow.hidden = recentLabel.hidden = recents.length === 0;
    favRow.replaceChildren(...tools.favourites.peek().map((c) => swatch(c)), addFav);
    mark();
  };

  const sb = el('div', 'sb-square');
  sb.setAttribute('aria-label', 'Saturation and brightness');
  const sbThumb = el('span', 'thumb');
  sb.appendChild(sbThumb);
  const hue = el('div', 'hue-strip');
  hue.setAttribute('aria-label', 'Hue');
  const hueThumb = el('span', 'thumb');
  hue.appendChild(hueThumb);
  const hex = el('input', 'hex');
  hex.setAttribute('aria-label', 'Hex colour');
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.autocapitalize = 'off';

  draggable(
    sb,
    (fx, fy) => choose(hsbToHex(hsb.h, fx, 1 - fy), false, { ...hsb, s: fx, b: 1 - fy }),
    () => commit(),
  );
  draggable(
    hue,
    (fx) => choose(hsbToHex(fx * 360, hsb.s, hsb.b), false, { ...hsb, h: fx * 360 }),
    () => commit(),
  );
  const applyHex = () => {
    const v = hex.value.trim().toLowerCase();
    const full = v.startsWith('#') ? v : `#${v}`;
    if (isHex(full)) choose(full, true);
    else {
      hex.setAttribute('aria-invalid', 'true');
      hex.value = color;
    }
  };
  hex.addEventListener('change', applyHex);
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyHex();
  });
  hex.addEventListener('input', () => hex.removeAttribute('aria-invalid'));

  function mark() {
    for (const b of root.querySelectorAll<HTMLElement>('.swatch[data-color]'))
      b.setAttribute('aria-pressed', String(b.dataset.color === color));
  }
  function show() {
    sb.style.setProperty('--hue', String(hsb.h));
    sbThumb.style.left = `${hsb.s * 100}%`;
    sbThumb.style.top = `${(1 - hsb.b) * 100}%`;
    hueThumb.style.left = `${(hsb.h / 360) * 100}%`;
    if (document.activeElement !== hex) hex.value = color;
    root.style.setProperty('--current', shown(color));
    mark();
  }
  function commit() {
    onPick(color, true);
    tools.recents.value = pushRecent(tools.recents.peek(), color);
    renderRows();
  }
  function choose(c: string, done: boolean, keep?: { h: number; s: number; b: number }) {
    color = c.toLowerCase();
    // dragging keeps the exact HSB (a grey would otherwise lose its hue)
    hsb = keep ?? hexToHsb(color);
    show();
    if (done) commit();
    else onPick(color, false);
  }

  const label = (t: string) => el('span', 'picker-label', t);
  const custom = el('div', 'picker-custom');
  const hexRow = el('div', 'hex-row');
  const preview = el('span', 'hex-preview');
  hexRow.append(preview, hex);
  custom.append(sb, hue, hexRow);
  root.append(grid, recentLabel, recentRow, label('Favourites'), favRow, label('Custom'), custom);
  renderRows();
  show();
  return root;
}
