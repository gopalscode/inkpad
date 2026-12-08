const KEY = 'inkpad.debug';
const MAX_LINES = 14;
const EVENTS = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'touchstart',
  'touchend',
  'touchcancel',
  'contextmenu',
  'selectstart',
  'dblclick',
  'click',
  'gesturestart',
];

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** ?debug=1 turns the event log on and remembers it, so the Home Screen app shows it too. */
export function debugEnabled(search: string, store: Store): boolean {
  const flag = new URLSearchParams(search).get('debug');
  if (flag === '1') store.setItem(KEY, '1');
  if (flag === '0') store.removeItem(KEY);
  return store.getItem(KEY) === '1';
}

function describe(e: Event): string {
  if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
    const t = e.changedTouches[0] as (Touch & { touchType?: string }) | undefined;
    return t ? ` ${t.touchType ?? '?'} force ${t.force.toFixed(2)}` : '';
  }
  if (typeof PointerEvent !== 'undefined' && e instanceof PointerEvent) return ` ${e.pointerType}`;
  return '';
}

/**
 * On-screen log of the native events Safari sends, each marked with whether the app cancelled it,
 * so a buzz on the iPad can be matched to the event behind it. Text only: never HTML.
 */
export function mountEventLog(host: HTMLElement, build: string): () => void {
  const panel = document.createElement('div');
  panel.className = 'event-log';
  const head = document.createElement('div');
  head.textContent = `Inkpad ${build} · ?debug=0 hides this`;
  const list = document.createElement('div');
  panel.append(head, list);
  host.appendChild(panel);

  const t0 = performance.now();
  const add = (line: string): void => {
    const row = document.createElement('div');
    row.textContent = line;
    list.prepend(row);
    while (list.childElementCount > MAX_LINES) list.lastElementChild!.remove();
  };
  // window, bubble phase: runs after the app's own handlers, so defaultPrevented is final
  const onEvent = (e: Event): void => {
    const s = ((performance.now() - t0) / 1000).toFixed(2);
    const verdict = e.cancelable ? (e.defaultPrevented ? 'cancelled' : 'NOT cancelled') : 'not cancelable';
    add(`${s}s ${e.type}${describe(e)} · ${verdict}`);
  };
  const onSelection = (): void => {
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed) add('selection made');
  };
  for (const type of EVENTS) window.addEventListener(type, onEvent, { passive: true });
  document.addEventListener('selectionchange', onSelection);
  return () => {
    for (const type of EVENTS) window.removeEventListener(type, onEvent);
    document.removeEventListener('selectionchange', onSelection);
    panel.remove();
  };
}
