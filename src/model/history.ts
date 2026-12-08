import { invertMatrix } from './matrix';
import type { Command } from './types';
import { isItem, type Element } from '../items/types';

export function invert(cmd: Command): Command {
  switch (cmd.type) {
    case 'add':
      return { type: 'remove', strokes: cmd.strokes };
    case 'remove':
      return { type: 'add', strokes: cmd.strokes };
    case 'replace':
      return { type: 'replace', removed: cmd.added, added: cmd.removed };
    case 'transform':
      return { type: 'transform', ids: cmd.ids, matrix: invertMatrix(cmd.matrix) };
    case 'style':
      return { type: 'style', ids: cmd.ids, before: cmd.after, after: cmd.before };
  }
}

const STROKE_OVERHEAD_BYTES = 200;

function strokesBytes(elements: Element[]): number {
  let n = 0;
  for (const e of elements)
    n += isItem(e)
      ? JSON.stringify(e.data).length * 2 + STROKE_OVERHEAD_BYTES
      : e.points.byteLength + STROKE_OVERHEAD_BYTES;
  return n;
}

const ID_BYTES = 40;
const PATCH_BYTES = 48;

/** Text and table edits carry an item's whole data in the patch. */
function patchDataBytes(patches: { data?: unknown }[]): number {
  let n = 0;
  for (const p of patches) if (p.data !== undefined) n += JSON.stringify(p.data).length * 2;
  return n;
}

export function commandBytes(cmd: Command): number {
  switch (cmd.type) {
    case 'replace':
      return strokesBytes(cmd.removed) + strokesBytes(cmd.added);
    case 'transform':
      return cmd.ids.length * ID_BYTES + 64;
    case 'style':
      return (
        cmd.ids.length * (ID_BYTES + 2 * PATCH_BYTES) + patchDataBytes(cmd.before) + patchDataBytes(cmd.after)
      );
    default:
      return strokesBytes(cmd.strokes);
  }
}

/** Linear undo stack. entries[0..cursor) are done; entries[cursor..] are redoable. */
export class History {
  private entries: Command[];
  private cursor: number;

  constructor(entries: Command[] = [], cursor: number = entries.length) {
    this.entries = entries;
    this.cursor = Math.max(0, Math.min(cursor, entries.length));
  }

  push(cmd: Command): void {
    this.entries.length = this.cursor;
    this.entries.push(cmd);
    this.cursor++;
  }

  undo(): Command | null {
    if (this.cursor === 0) return null;
    this.cursor--;
    return invert(this.entries[this.cursor]!);
  }

  redo(): Command | null {
    if (this.cursor === this.entries.length) return null;
    return this.entries[this.cursor++]!;
  }

  get canUndo(): boolean {
    return this.cursor > 0;
  }

  get canRedo(): boolean {
    return this.cursor < this.entries.length;
  }

  /** The newest entries that fit both caps, with the cursor re-based onto them. */
  persistable(limit = 200, maxBytes = 2_000_000): { entries: Command[]; cursor: number } {
    let start = Math.max(0, this.entries.length - limit);
    let bytes = 0;
    for (let i = this.entries.length - 1; i >= start; i--) {
      bytes += commandBytes(this.entries[i]!);
      if (bytes > maxBytes) {
        start = i + 1;
        break;
      }
    }
    return { entries: this.entries.slice(start), cursor: Math.max(0, this.cursor - start) };
  }
}
