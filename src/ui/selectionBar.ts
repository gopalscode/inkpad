import { effect } from '../app/signal';
import type { Editor } from '../editor/editor';
import { ROTATE_OFFSET_PX } from '../tools/selectDrag';

const GAP = 12;
/** Above the box the menu also has to clear the rotate knob (5 px radius plus room to grab it). */
const GAP_ABOVE = ROTATE_OFFSET_PX + 22;
const EDGE = 8;

/**
 * The floating menu above a selection (Edit and table rows and columns when they apply, then Copy,
 * Duplicate, Delete, Front, Back), or a lone
 * Paste where the lasso tapped. Lives outside the stage, which cancels touches for drawing.
 */
export function mountSelectionBar(editor: Editor): () => void {
  const bar = document.createElement('div');
  bar.className = 'sel-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Selection');
  bar.hidden = true;
  document.body.appendChild(bar);

  const item = (label: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => {
      run();
    });
    return b;
  };
  const copy = item('Copy', () => editor.copySelection());
  const dup = item('Duplicate', () => editor.duplicateSelection());
  const del = item('Delete', () => editor.deleteSelection());
  const front = item('Front', () => editor.restack(true));
  const back = item('Back', () => editor.restack(false));
  const paste = item('Paste', () => editor.paste());
  const edit = item('Edit', () => editor.editSelection());
  const row = item('Add row', () => editor.growTable('row'));
  const col = item('Add column', () => editor.growTable('col'));

  const stop = effect(() => {
    const sel = editor.selection.value;
    const canPaste = editor.canPaste.value;
    if (!sel) {
      bar.hidden = true;
      return;
    }
    const typing = sel.count && editor.selectionEditable() ? [edit] : [];
    const table = sel.count && editor.selectedTable() ? [row, col] : [];
    bar.replaceChildren(
      ...(sel.count ? [...typing, ...table, copy, dup, del, front, back] : canPaste ? [paste] : []),
    );
    bar.hidden = bar.childElementCount === 0;
    if (bar.hidden) return;
    const { width, height } = bar.getBoundingClientRect();
    const above = sel.y - (sel.count ? GAP_ABOVE : GAP) - height;
    const top = above > EDGE + 56 ? above : sel.y + sel.h + GAP;
    const left = Math.min(Math.max(EDGE, sel.x + sel.w / 2 - width / 2), innerWidth - width - EDGE);
    bar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  });

  return () => {
    stop();
    bar.remove();
  };
}
