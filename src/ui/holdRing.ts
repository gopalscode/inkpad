import type { ClientHoldSession, Editor } from '../editor/editor';
import { ringSlotAt } from '../input/hold';
import { displayColor } from '../tools/palette';
import { INK_TOOLS, TOOL_IDS, type ToolId } from '../tools/state';
import { penArt } from './penArt';
import { closePopover } from './popover';
import { TOOL_LABELS } from './toolbar';

/** Distance from the ring's centre to each tool, CSS px. */
export const RING_RADIUS = 76;
const CENTRE_R = 26; // inside this, a lift or tap means the centre button
const OUTER_R = RING_RADIUS + 52; // beyond this, a lift picks nothing
const MARGIN = RING_RADIUS + 30; // keep the whole ring on screen

/**
 * Hold the Pencil still to open a ring of every tool at its tip (Safari never hands Pencil
 * double-tap or squeeze to web pages). Keep the Pencil down and slide to a tool, then lift to take
 * it, or lift in the middle and tap. The centre swaps back to the previous tool.
 */
export function mountHoldRing(editor: Editor): () => void {
  const { tools } = editor;
  let close: (() => void) | null = null;

  editor.holdHandler = (x, y): ClientHoldSession => {
    close?.();
    closePopover();
    const cx = Math.min(Math.max(x, MARGIN), innerWidth - MARGIN);
    const cy = Math.min(Math.max(y, MARGIN), innerHeight - MARGIN);

    const backdrop = document.createElement('div');
    backdrop.className = 'ring-backdrop';
    const ring = document.createElement('div');
    ring.className = 'hold-ring';
    ring.setAttribute('role', 'menu');
    ring.setAttribute('aria-label', 'Tools');
    ring.style.left = `${cx}px`;
    ring.style.top = `${cy}px`;

    const current = tools.tool.peek();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const tip = (b: HTMLElement, t: ToolId) => {
      if ((INK_TOOLS as string[]).includes(t))
        b.style.setProperty(
          '--tip',
          displayColor(tools.ink[t as (typeof INK_TOOLS)[number]].peek().color, dark),
        );
    };
    const slots = TOOL_IDS.map((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ring-tool';
      b.dataset.tool = t;
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-label', TOOL_LABELS[t]);
      b.setAttribute('aria-checked', String(t === current));
      const a = (i / TOOL_IDS.length) * 2 * Math.PI;
      b.style.setProperty('--x', `${Math.sin(a) * RING_RADIUS}px`);
      b.style.setProperty('--y', `${-Math.cos(a) * RING_RADIUS}px`);
      b.style.setProperty('--i', String(i));
      b.appendChild(penArt(t));
      tip(b, t);
      b.addEventListener('click', () => pick(t));
      return b;
    });
    const prev = tools.previous();
    const centre = document.createElement('button');
    centre.type = 'button';
    centre.className = 'ring-centre';
    centre.setAttribute('role', 'menuitem');
    centre.setAttribute('aria-label', `Back to ${TOOL_LABELS[prev]}`);
    centre.appendChild(penArt(prev));
    tip(centre, prev);
    centre.addEventListener('click', () => pick(prev));
    ring.append(...slots, centre);
    backdrop.appendChild(ring);
    document.body.appendChild(backdrop);

    const hot = (slot: number | 'centre' | null) => {
      slots.forEach((b, i) => b.toggleAttribute('data-hot', slot === i));
      centre.toggleAttribute('data-hot', slot === 'centre');
    };
    function pick(t: ToolId) {
      tools.select(t);
      done();
    }
    function done() {
      if (close !== done) return;
      close = null;
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
    };
    // a tap anywhere off the ring closes it, and never reaches the canvas underneath
    backdrop.addEventListener('pointerdown', (e) => {
      if (e.target === backdrop) {
        e.preventDefault();
        done();
      }
    });
    document.addEventListener('keydown', onKey);
    close = done;

    const slotAt = (px: number, py: number) =>
      ringSlotAt(px - cx, py - cy, TOOL_IDS.length, CENTRE_R, OUTER_R);
    return {
      move: (px, py) => hot(slotAt(px, py)),
      end: (px, py) => {
        const slot = slotAt(px, py);
        hot(null);
        if (typeof slot === 'number') pick(TOOL_IDS[slot]!);
        else if (slot === null) done();
        // lifting in the middle leaves the ring open for a tap
      },
      // a system cancel is not a choice: close with no change
      cancel: done,
    };
  };

  return () => {
    close?.();
    editor.holdHandler = null;
  };
}
