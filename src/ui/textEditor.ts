import { effect } from '../app/signal';
import type { EditTarget, Editor } from '../editor/editor';
import { cellRect, CELL_PAD, fitRows, tableMeasure, tableSize } from '../items/table';
import { fontFor, layoutText, LINE_HEIGHT, TEXT_PAD, textBoxHeight } from '../items/text';
import type { Item, TableItem, TextItem } from '../items/types';
import { displayColor } from '../tools/palette';

/** Typing pauses this long before the text is saved as one undo step (SPEC §8.7). */
const IDLE_COMMIT_MS = 500;

const measureCtx = () => document.createElement('canvas').getContext('2d')!;

/**
 * Typing into a text box or a table cell: a textarea laid exactly over it (same font, size and
 * transform), saved after a pause, on blur and when the app is put away. Text only ever reaches the
 * page through the textarea's value and canvas fillText, never as markup.
 */
export function mountTextEditor(editor: Editor): () => void {
  let open: {
    target: EditTarget;
    area: HTMLTextAreaElement;
    timer: ReturnType<typeof setTimeout> | undefined;
    stopFollow: () => void;
  } | null = null;
  const ctx = measureCtx();
  const dark = matchMedia('(prefers-color-scheme: dark)');

  /** The item as it stands, the text in the box, and how big that makes it. */
  function draft(target: EditTarget, text: string): { data: Item['data']; w: number; h: number } {
    const it = target.item;
    if (it.kind === 'text') {
      ctx.font = fontFor(it.data);
      const lines = layoutText(text, it.w - TEXT_PAD * 2, (s) => ctx.measureText(s).width).length;
      return { data: { ...it.data, text }, w: it.w, h: textBoxHeight(lines, it.data.size) };
    }
    const [r, c] = target.cell!;
    const cells = it.data.cells.map((row, i) => (i === r ? row.map((v, k) => (k === c ? text : v)) : row));
    const data = fitRows({ ...it.data, cells }, tableMeasure(ctx, it.data));
    return { data, ...tableSize(data) };
  }

  const current = (t: EditTarget) =>
    t.item.kind === 'text' ? t.item.data.text : t.item.data.cells[t.cell![0]]![t.cell![1]]!;

  /** Save what has been typed since the last save (nothing when it is unchanged). */
  function commit(): void {
    if (!open) return;
    clearTimeout(open.timer);
    open.timer = undefined;
    const { target, area } = open;
    if (area.value === current(target) && !target.draft) return;
    if (target.draft && area.value === '') return; // an untouched new box is never added
    const saved = editor.commitItem(target.item, draft(target, area.value), target.draft);
    open.target = { ...target, item: saved, draft: false } as EditTarget;
    place();
  }

  function close(): void {
    if (!open) return;
    commit();
    const { target, area, stopFollow } = open;
    open = null;
    stopFollow();
    area.remove();
    // a text box emptied out is removed, as in Notes
    if (target.item.kind === 'text' && !target.draft) {
      const now = editor.itemById(target.item.id);
      if (now?.kind === 'text' && now.data.text === '') editor.removeItem(now);
    }
  }

  /** Lay the textarea over its box (or cell) at the current view. */
  function place(): void {
    if (!open) return;
    const { target, area } = open;
    const it = (editor.itemById(target.item.id) ?? target.item) as TextItem | TableItem;
    const [a, b, c, d, e, f] = editor.itemScreenMatrix(it);
    let [x, y, w, h, pad] = [0, 0, it.w, it.h, TEXT_PAD];
    let font: string;
    let size: number;
    if (it.kind === 'text') {
      font = fontFor(it.data);
      size = it.data.size;
      h = Math.max(h, textBoxHeight(1, size));
    } else {
      [x, y, w, h] = cellRect(it.data, target.cell![0], target.cell![1]);
      pad = CELL_PAD;
      size = it.data.size;
      font = fontFor({ font: 'sans', size, bold: false, italic: false, code: false });
    }
    const s = area.style;
    s.font = font;
    s.lineHeight = String(LINE_HEIGHT);
    s.padding = `${pad}px`;
    s.width = `${w}px`;
    s.height = `${h}px`;
    s.color = displayColor(it.data.color, dark.matches);
    s.textAlign = it.kind === 'text' && it.data.align === 'center' ? 'center' : 'left';
    s.transform = `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f}) translate(${x}px, ${y}px)`;
  }

  editor.textClose = close;
  editor.textHandler = (target) => {
    close();
    const area = document.createElement('textarea');
    area.className = 'item-editor';
    area.setAttribute('aria-label', target.item.kind === 'text' ? 'Text' : 'Table cell');
    area.spellcheck = true;
    area.value = current(target);
    editor.overlayHost.appendChild(area);
    const stopFollow = effect(() => {
      void editor.viewVersion.value;
      place();
    });
    open = { target, area, timer: undefined, stopFollow };
    place();
    area.addEventListener('input', () => {
      if (!open) return;
      // grow with the text right away; the save waits for a pause
      const it = open.target.item;
      if (it.kind === 'text') {
        ctx.font = fontFor(it.data);
        const lines = layoutText(area.value, it.w - TEXT_PAD * 2, (s) => ctx.measureText(s).width).length;
        area.style.height = `${textBoxHeight(lines, it.data.size)}px`;
      }
      clearTimeout(open.timer);
      open.timer = setTimeout(commit, IDLE_COMMIT_MS);
    });
    area.addEventListener('blur', close);
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') area.blur();
      // Tab moves to the next cell of a table
      if (e.key === 'Tab' && open?.target.item.kind === 'table') {
        e.preventDefault();
        const t = (editor.itemById(open.target.item.id) ?? open.target.item) as TableItem;
        const [r, c] = open.target.cell!;
        const next: [number, number] =
          c + 1 < t.data.cols.length ? [r, c + 1] : r + 1 < t.data.rows.length ? [r + 1, 0] : [r, c];
        area.blur();
        const now = editor.itemById(t.id) as TableItem | null;
        if (now) editor.textHandler?.({ item: now, cell: next, draft: false });
      }
      e.stopPropagation(); // tool shortcuts stay off while typing
    });
    area.focus();
  };

  // the app may be killed once put away: whatever was typed is saved first
  const flush = () => commit();
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') commit();
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    close();
    editor.textHandler = null;
    editor.textClose = null;
    removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
