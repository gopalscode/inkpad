const STAGE_EVENTS = ['touchstart', 'touchmove', 'touchend', 'dblclick'];
const APP_EVENTS = ['contextmenu', 'selectstart', 'gesturestart'];

function editable(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || t.matches('input, textarea, select'));
}

/**
 * Stop iOS's own gesture recognisers. A resting or slow Apple Pencil trips Safari's long-press,
 * loupe and text-selection recognisers, and each plays a haptic on Pencil Pro. CSS (touch-action,
 * user-select, touch-callout) doesn't reach them; cancelling the native events does, while pointer
 * events keep arriving.
 * - On the stage, native touches are cancelled, except in a text box being typed into (caret,
 *   word selection, loupe). Not on the toolbar: buttons need their click.
 * - Everywhere, long-press menus, text selection and Safari's page pinch are cancelled, except in
 *   text fields. Returns a function that removes every listener.
 */
export function suppressSystemGestures(stage: HTMLElement): () => void {
  const cancel = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };
  const cancelOutsideFields = (e: Event): void => {
    if (!editable(e.target)) cancel(e);
  };
  const opts: AddEventListenerOptions = { passive: false };
  for (const type of STAGE_EVENTS) stage.addEventListener(type, cancelOutsideFields, opts);
  for (const type of APP_EVENTS) document.addEventListener(type, cancelOutsideFields, opts);
  return () => {
    for (const type of STAGE_EVENTS) stage.removeEventListener(type, cancelOutsideFields);
    for (const type of APP_EVENTS) document.removeEventListener(type, cancelOutsideFields);
  };
}
