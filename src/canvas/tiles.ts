import type { BBox, ID, Stroke } from '../model/types';
import type { View } from './viewport';

export const TILE_PX = 512;
const TILE_BYTES = TILE_PX * TILE_PX * 4;

export type CanvasFactory = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface TileCacheOptions {
  budgetBytes: number;
  /** Paint the given ids. ctx is already cleared and transformed so page units map to tile pixels. */
  draw: (ctx: Ctx2D, ids: Set<ID>, tileBBox: BBox, scale: number) => void;
  query: (bbox: BBox) => Set<ID>;
  createCanvas?: CanvasFactory;
  dpr?: number;
  maxBuildsPerFrame?: number;
}

interface Tile {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: Ctx2D;
  dirty: boolean;
  lastUsed: number;
}

const defaultFactory: CanvasFactory = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** Committed ink rasterised into fixed-size tiles at a power-of-two zoom bucket. */
export class TileCache {
  private tiles = new Map<string, Tile>();
  private bucket = 1;
  private frame = 0;
  private readonly createCanvas: CanvasFactory;
  private readonly dpr: number;
  private readonly maxBuilds: number;

  constructor(private opts: TileCacheOptions) {
    this.createCanvas = opts.createCanvas ?? defaultFactory;
    this.dpr = opts.dpr ?? 1;
    this.maxBuilds = opts.maxBuildsPerFrame ?? 8;
  }

  bucketFor(zoom: number): number {
    return Math.min(8, Math.max(0.125, 2 ** Math.ceil(Math.log2(zoom) - 1e-9)));
  }

  /** Page units covered by one tile edge at the current bucket. */
  private get span(): number {
    return TILE_PX / (this.bucket * this.dpr);
  }

  private tileBBox(tx: number, ty: number): BBox {
    const s = this.span;
    return [tx * s, ty * s, (tx + 1) * s, (ty + 1) * s];
  }

  private forTiles(b: BBox, fn: (tx: number, ty: number) => void): void {
    const s = this.span;
    for (let ty = Math.floor(b[1] / s); ty < Math.ceil(b[3] / s); ty++)
      for (let tx = Math.floor(b[0] / s); tx < Math.ceil(b[2] / s); tx++) fn(tx, ty);
  }

  private forTilesTouching(b: BBox, fn: (key: string) => void): void {
    const s = this.span;
    for (let ty = Math.floor(b[1] / s); ty <= Math.floor(b[3] / s); ty++)
      for (let tx = Math.floor(b[0] / s); tx <= Math.floor(b[2] / s); tx++) fn(`${tx},${ty}`);
  }

  invalidate(bbox: BBox): void {
    this.forTilesTouching(bbox, (k) => {
      const t = this.tiles.get(k);
      if (t) t.dirty = true;
    });
  }

  invalidateAll(): void {
    for (const t of this.tiles.values()) t.dirty = true;
  }

  /** Pen-up handoff: paint one new stroke on top of the clean tiles it touches, synchronously. */
  drawStrokeNow(stroke: Stroke): void {
    const ids = new Set([stroke.id]);
    this.forTilesTouching(stroke.bbox, (k) => {
      const t = this.tiles.get(k);
      if (!t || t.dirty) return;
      const [tx, ty] = k.split(',').map(Number) as [number, number];
      this.paint(t, tx, ty, ids, false);
    });
  }

  private paint(t: Tile, tx: number, ty: number, ids: Set<ID>, clear: boolean): void {
    const scale = this.bucket * this.dpr;
    const bbox = this.tileBBox(tx, ty);
    t.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (clear) t.ctx.clearRect(0, 0, TILE_PX, TILE_PX);
    t.ctx.setTransform(scale, 0, 0, scale, -bbox[0] * scale, -bbox[1] * scale);
    this.opts.draw(t.ctx, ids, bbox, scale);
  }

  private build(key: string, tx: number, ty: number): boolean {
    let t = this.tiles.get(key);
    if (!t) {
      const canvas = this.createCanvas(TILE_PX, TILE_PX);
      const ctx = canvas.getContext('2d') as Ctx2D | null;
      if (!ctx) {
        // out of canvas memory: drop the canvas and try again on a later frame
        canvas.width = canvas.height = 0;
        return false;
      }
      t = { canvas, ctx, dirty: true, lastUsed: this.frame };
      this.tiles.set(key, t);
    }
    this.paint(t, tx, ty, this.opts.query(this.tileBBox(tx, ty)), true);
    t.dirty = false;
    return true;
  }

  /** Release a tile's backing store now; Safari otherwise holds it until GC. */
  private free(t: Tile): void {
    t.canvas.width = t.canvas.height = 0;
  }

  private clearTiles(): void {
    for (const t of this.tiles.values()) this.free(t);
    this.tiles.clear();
  }

  /**
   * Draw visible tiles into target (device pixels), building missing or dirty ones (visible first,
   * then one screen of margin) up to maxBuildsPerFrame. Returns true when more builds remain.
   */
  render(target: CanvasRenderingContext2D, v: View, viewportPx: { w: number; h: number }): boolean {
    this.frame++;
    const b = this.bucketFor(v.zoom);
    if (b !== this.bucket) {
      this.bucket = b;
      this.clearTiles();
    }
    const w = viewportPx.w / v.zoom;
    const h = viewportPx.h / v.zoom;
    const visible: BBox = [v.x, v.y, v.x + w, v.y + h];
    const margin: BBox = [v.x - w, v.y - h, v.x + 2 * w, v.y + 2 * h];

    let builds = 0;
    let pending = false;
    const need = (tx: number, ty: number) => {
      const key = `${tx},${ty}`;
      const t = this.tiles.get(key);
      if (t) t.lastUsed = this.frame;
      if (t && !t.dirty) return;
      if (builds < this.maxBuilds) {
        builds++;
        if (this.build(key, tx, ty)) this.tiles.get(key)!.lastUsed = this.frame;
        else pending = true;
      } else pending = true;
    };
    this.forTiles(visible, need);
    this.forTiles(margin, need);

    const dpr = this.dpr;
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.clearRect(0, 0, viewportPx.w * dpr, viewportPx.h * dpr);
    const s = this.span;
    const sizePx = s * v.zoom * dpr;
    this.forTiles(visible, (tx, ty) => {
      const t = this.tiles.get(`${tx},${ty}`);
      if (!t) return;
      target.drawImage(
        t.canvas,
        (tx * s - v.x) * v.zoom * dpr,
        (ty * s - v.y) * v.zoom * dpr,
        sizePx,
        sizePx,
      );
    });

    this.evict();
    return pending;
  }

  private evict(): void {
    let bytes = this.tiles.size * TILE_BYTES;
    if (bytes <= this.opts.budgetBytes) return;
    const byAge = [...this.tiles.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, t] of byAge) {
      if (bytes <= this.opts.budgetBytes || t.lastUsed === this.frame) break;
      this.free(t);
      this.tiles.delete(key);
      bytes -= TILE_BYTES;
    }
  }

  tileKeys(): string[] {
    return [...this.tiles.keys()];
  }

  dirtyKeys(): string[] {
    return [...this.tiles.entries()].filter(([, t]) => t.dirty).map(([k]) => k);
  }
}
