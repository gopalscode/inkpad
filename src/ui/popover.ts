const EDGE = 8;
const GAP = 8;

let current: { el: HTMLElement; anchor: HTMLElement; close: () => void } | null = null;

/**
 * Show content in a floating panel under anchor (one panel at a time). Closes on a tap outside,
 * Escape, or when the same anchor opens it again. Returns the close function.
 */
export function openPopover(
  anchor: HTMLElement,
  content: HTMLElement,
  label: string,
  onClose?: () => void,
): () => void {
  closePopover();
  const el = document.createElement('div');
  el.className = 'popover';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', label);
  el.appendChild(content);
  document.body.appendChild(el);

  const place = () => {
    const a = anchor.getBoundingClientRect();
    const { width } = el.getBoundingClientRect();
    const left = Math.min(Math.max(EDGE, a.left + a.width / 2 - width / 2), innerWidth - width - EDGE);
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(a.bottom + GAP)}px)`;
    el.style.setProperty('--arrow-x', `${Math.round(a.left + a.width / 2 - left)}px`);
  };
  place();

  const outside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (!el.contains(t) && !anchor.contains(t)) close();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  // next tick: the tap that opened the panel must not close it
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  document.addEventListener('keydown', key);
  addEventListener('resize', place);
  anchor.setAttribute('aria-expanded', 'true');

  function close() {
    if (current?.el !== el) return;
    current = null;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key);
    removeEventListener('resize', place);
    anchor.setAttribute('aria-expanded', 'false');
    el.remove();
    onClose?.();
  }
  current = { el, anchor, close };
  return close;
}

export function closePopover(): void {
  current?.close();
}

export function popoverAnchor(): HTMLElement | null {
  return current?.anchor ?? null;
}
