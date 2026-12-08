import { signal, type Signal } from '../app/signal';
import { PEN_PRESETS } from '../ink/pens';
import type { PenKind } from '../model/types';
import { isHex } from './palette';
import { SHAPE_KINDS } from '../items/shapes';
import type { Fill, ShapeKind } from '../items/types';

export type PenToolId = PenKind;
export type InkToolId = PenToolId | 'highlighter';
export type ToolId = InkToolId | 'eraser' | 'lasso' | 'laser';

export interface InkSettings {
  color: string;
  size: number;
  opacity: number;
}
export interface EraserSettings {
  mode: 'stroke' | 'partial';
  /** Diameter in screen px. */
  size: number;
  switchBack: boolean;
}
export interface LassoSettings {
  mode: 'free' | 'rect';
}
export interface ShapeSettings {
  kind: ShapeKind;
  fill: Fill;
}
export interface LaserSettings {
  delayMs: number;
}

export const TOOL_IDS: ToolId[] = [
  'ballpoint',
  'fountain',
  'brush',
  'mono',
  'highlighter',
  'eraser',
  'lasso',
  'laser',
];
export const INK_TOOLS: InkToolId[] = ['ballpoint', 'fountain', 'brush', 'mono', 'highlighter'];
export const HIGHLIGHTER_SIZES: [number, number, number, number, number] = [8, 12, 16, 24, 32];
export const ERASER_SIZES = [8, 16, 32] as const;
const DEFAULT_INK_COLOR = '#1d1b19';

export function inkSizes(t: InkToolId): readonly number[] {
  return t === 'highlighter' ? HIGHLIGHTER_SIZES : PEN_PRESETS[t].sizes;
}

function defaultInk(t: InkToolId): InkSettings {
  if (t === 'highlighter') return { color: '#f2c94c', size: 16, opacity: 0.35 };
  return {
    color: DEFAULT_INK_COLOR,
    size: PEN_PRESETS[t].sizes[t === 'ballpoint' || t === 'mono' ? 1 : 2],
    opacity: 1,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export class ToolState {
  readonly tool = signal<ToolId>('ballpoint');
  readonly ink = Object.fromEntries(INK_TOOLS.map((t) => [t, signal(defaultInk(t))])) as Record<
    InkToolId,
    Signal<InkSettings>
  >;
  readonly eraser = signal<EraserSettings>({ mode: 'partial', size: 16, switchBack: false });
  readonly lasso = signal<LassoSettings>({ mode: 'free' });
  readonly laser = signal<LaserSettings>({ delayMs: 2500 });
  /** The shape the Insert menu places next, and how it is filled. */
  readonly shape = signal<ShapeSettings>({ kind: 'rect', fill: 'none' });
  /** Diagram ids placed most recently first (the picker shows them on top). */
  readonly stampRecents = signal<string[]>([]);
  readonly recents = signal<string[]>([]);
  readonly favourites = signal<string[]>([]);
  private prev: ToolId = 'ballpoint';

  select(t: ToolId): void {
    const cur = this.tool.peek();
    if (t === cur) return;
    this.prev = cur;
    this.tool.value = t;
  }

  previous(): ToolId {
    return this.prev;
  }

  setInk(t: InkToolId, patch: Partial<InkSettings>): void {
    this.ink[t].value = { ...this.ink[t].peek(), ...patch };
  }

  toJSON() {
    return {
      tool: this.tool.peek(),
      prev: this.prev,
      ink: Object.fromEntries(INK_TOOLS.map((t) => [t, this.ink[t].peek()])),
      eraser: this.eraser.peek(),
      lasso: this.lasso.peek(),
      laser: this.laser.peek(),
      shape: this.shape.peek(),
      stampRecents: this.stampRecents.peek(),
      recents: this.recents.peek(),
      favourites: this.favourites.peek(),
    };
  }

  /** Validates every field; anything malformed falls back to its default. */
  static fromJSON(v: unknown): ToolState {
    const s = new ToolState();
    if (!isObj(v)) return s;
    const isTool = (x: unknown): x is ToolId => TOOL_IDS.includes(x as ToolId);
    if (isTool(v.tool)) s.tool.value = v.tool;
    if (isTool(v.prev)) s.prev = v.prev;
    if (isObj(v.ink)) {
      for (const t of INK_TOOLS) {
        const i = v.ink[t];
        if (!isObj(i)) continue;
        const d = defaultInk(t);
        s.ink[t].value = {
          color: typeof i.color === 'string' && isHex(i.color) ? i.color : d.color,
          size: num(i.size, 0.5, 64, d.size),
          opacity: num(i.opacity, 0.05, 1, d.opacity),
        };
      }
    }
    if (isObj(v.eraser)) {
      const e = v.eraser;
      s.eraser.value = {
        mode: e.mode === 'stroke' ? 'stroke' : 'partial',
        size: num(e.size, 4, 96, 16),
        switchBack: e.switchBack === true,
      };
    }
    if (isObj(v.lasso)) s.lasso.value = { mode: v.lasso.mode === 'rect' ? 'rect' : 'free' };
    if (isObj(v.laser)) s.laser.value = { delayMs: num(v.laser.delayMs, 1000, 5000, 2500) };
    if (isObj(v.shape))
      s.shape.value = {
        kind: SHAPE_KINDS.includes(v.shape.kind as ShapeKind) ? (v.shape.kind as ShapeKind) : 'rect',
        fill: v.shape.fill === 'solid' || v.shape.fill === 'tint' ? v.shape.fill : 'none',
      };
    if (Array.isArray(v.stampRecents))
      s.stampRecents.value = v.stampRecents
        .filter((x): x is string => typeof x === 'string' && /^[a-z0-9-]{1,32}$/.test(x))
        .slice(0, 8);
    const colors = (x: unknown) =>
      Array.isArray(x) ? x.filter((c): c is string => typeof c === 'string' && isHex(c)).slice(0, 8) : [];
    s.recents.value = colors(v.recents);
    s.favourites.value = colors(v.favourites);
    return s;
  }
}
