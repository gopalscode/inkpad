const STAGE_EVENTS = ['touchstart', 'touchmove', 'touchend', 'contextmenu', 'selectstart', 'dblclick'];

/**
 * Stop iOS's own gesture recognisers on the drawing surface. A resting or slow Apple Pencil trips
 * Safari's long-press, loupe and text-selection recognisers, and each plays a haptic on Pencil Pro.
 * CSS (touch-action, user-select, touch-callout) doesn't reach them; cancelling the native touch
 * events does, while pointer events keep arriving. Only the stage is covered, so toolbar buttons
 * still get their synthesized click. Returns a function that removes every listener.
 */
export function suppressSystemGestures(stage: HTMLElement): () => void {
  const cancel = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };
  const opts: AddEventListenerOptions = { passive: false };
  for (const type of STAGE_EVENTS) stage.addEventListener(type, cancel, opts);
  // Safari's proprietary pinch events zoom the whole page despite user-scalable=no
  document.addEventListener('gesturestart', cancel, opts);
  return () => {
    for (const type of STAGE_EVENTS) stage.removeEventListener(type, cancel);
    document.removeEventListener('gesturestart', cancel);
  };
}
