import { signal, type Signal } from '../app/signal';
import { formatRoute } from '../app/route';
import { SpatialGrid } from '../canvas/grid';
import { createLayers, type Layers } from '../canvas/layers';
import { TileCache } from '../canvas/tiles';
import { panBy, screenToPage, zoomAt, type View } from '../canvas/viewport';
import { cachedOutline, dropOutline, inkBBox, outlineToPath, strokeOutline } from '../ink/outline';
import { capturePressure } from '../ink/pens';
import { paintStrokes } from '../ink/paint';
import { HoldDetector } from '../input/hold';
import { displayColor } from '../tools/palette';
import { INK_TOOLS, type InkToolId, type ToolState } from '../tools/state';
import { straightLine } from '../tools/straighten';
import { EraseSession, eraserRadius, type EraseDelta } from '../tools/eraser';
import type { GestureEvent } from '../input/gestures';
import { PointerRouter, type Sample } from '../input/router';
import { suppressSystemGestures } from '../input/suppress';
import { History } from '../model/history';
import { type BBox, type Command, type ID, type PenKind, type Stroke } from '../model/types';
import { ulid } from '../model/ulid';
import type { PageRepo, SaveStatus } from '../storage/repo';

export interface EditorInit {
  notebookId: ID;
  pageId: ID;
  view: View;
  tools: ToolState;
  strokes: Stroke[];
  history: { entries: Command[]; cursor: number };
}

/** iPad Safari kills tabs well before 256 MB of canvas; 96 MB is ~384 tiles, about 4 screens. */
const TILE_BUDGET_BYTES = 96 * 1024 * 1024;
/** A fit this soon after a gesture undo is the second tap of a double tap. */
const FIT_REVERTS_UNDO_MS = 400;
const VIEW_SAVE_MS = 2000;
/** Highlighter: hold still this long while drawing and the line straightens (as in Apple Notes). */
const STRAIGHTEN_HOLD_MS = 400;

interface LiveStroke {
  tool: InkToolId;
  pen: PenKind;
  size: number;
  color: string;
  opacity: number;
  /** Highlighter only: detects the hold, and true once the line has been straightened. */
  hold: HoldDetector | null;
  straight: boolean;
  points: number[]; // page units: x, y, p, t
  t0: number;
  /** Screen-space velocity of the last segment, px/ms, for the one-frame prediction. */
  vx: number;
  vy: number;
  lastT: number;
}

export class Editor {
  readonly tools: ToolState;
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  readonly zoom = signal(1);

  private layers: Layers;
  private stage: HTMLElement;
  private router: PointerRouter;
  private gestureUndoAt = -Infinity;
  private unsuppress: () => void;
  private strokes = new Map<ID, Stroke>();
  private grid = new SpatialGrid(256);
  private tiles!: TileCache;
  private history: History;
  private view: View;
  private maxZ = 0;
  private live: LiveStroke | null = null;
  private straightenTimer: ReturnType<typeof setTimeout> | null = null;
  /** The eraser gesture in progress: last page point and the tip in screen px (for its circle). */
  private erase: { session: EraseSession; x: number; y: number; sx: number; sy: number } | null = null;
  private inkDirty = true;
  private paperDirty = true;
  private colorScheme = matchMedia('(prefers-color-scheme: dark)');
  private liveDirty = false;
  private raf = 0;
  private viewDirty = false;
  private viewTimer: ReturnType<typeof setInterval>;
  private resizeObserver: ResizeObserver;
  private readonly notebookId: ID;
  private readonly pageId: ID;

  constructor(
    host: HTMLElement,
    private repo: PageRepo,
    init: EditorInit,
    private opts: { drawWithFinger: () => boolean; saveStatus: Signal<SaveStatus> },
  ) {
    this.notebookId = init.notebookId;
    this.pageId = init.pageId;
    this.tools = init.tools;
    this.view = { ...init.view };
    this.zoom.value = this.view.zoom;
    this.history = new History(init.history.entries, init.history.cursor);
    for (const s of init.strokes) this.addToMemory(s);
    this.syncUndoState();

    this.stage = document.createElement('div');
    this.stage.className = 'stage';
    this.stage.setAttribute('aria-label', 'Drawing canvas');
    host.appendChild(this.stage);
    this.layers = createLayers(this.stage);
    this.makeTiles();
    this.unsuppress = suppressSystemGestures(this.stage);

    this.router = new PointerRouter(
      this.layers.live,
      {
        strokeStart: (s) => this.strokeStart(s),
        strokeMove: (ss) => this.strokeMove(ss),
        strokeEnd: () => this.strokeEnd(),
        strokeCancel: () => this.strokeCancel(),
        gesture: (g) => this.onGesture(g),
      },
      this.opts,
    );

    this.resizeObserver = new ResizeObserver(() => {
      const dprBefore = this.layers.dpr;
      if (this.layers.resize()) {
        if (this.layers.dpr !== dprBefore) this.makeTiles();
        this.inkDirty = true;
        this.paperDirty = true;
        this.liveDirty = true;
        this.schedule();
      }
    });
    this.colorScheme.addEventListener('change', this.onSchemeChange);
    this.resizeObserver.observe(this.stage);

    this.viewTimer = setInterval(() => this.saveViewIfDirty(), VIEW_SAVE_MS);
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onHide);
    history.replaceState(null, '', formatRoute(this.notebookId, this.pageId, location.search));
    this.schedule();
    if (location.search.includes('e2e=1')) this.exposeTestHook();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    clearInterval(this.viewTimer);
    this.resizeObserver.disconnect();
    this.colorScheme.removeEventListener('change', this.onSchemeChange);
    this.router.destroy();
    this.unsuppress();
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onHide);
    this.stage.remove();
  }

  // ---- tools -------------------------------------------------------------

  /** The ink tool in use, or null when the eraser, lasso or laser is selected. */
  private inkTool(): InkToolId | null {
    const t = this.tools.tool.peek();
    return (INK_TOOLS as string[]).includes(t) ? (t as InkToolId) : null;
  }

  private get dark(): boolean {
    return this.colorScheme.matches;
  }

  undo(): boolean {
    const cmd = this.history.undo();
    if (cmd) this.applyCommand(cmd);
    return cmd !== undefined && cmd !== null;
  }

  redo(): void {
    const cmd = this.history.redo();
    if (cmd) this.applyCommand(cmd);
  }

  // ---- strokes -----------------------------------------------------------

  private pushSample(s: Sample): void {
    const live = this.live!;
    const [x, y] = screenToPage(this.view, s.x, s.y);
    const p = capturePressure(live.pen, s.p, s.alt);
    const n = live.points.length;
    if (n >= 4) {
      const dt = s.t - live.lastT;
      if (dt > 0) {
        const z = this.view.zoom;
        live.vx = ((x - live.points[n - 4]!) * z) / dt;
        live.vy = ((y - live.points[n - 3]!) * z) / dt;
      }
      // drop exact duplicates (coalesced events can repeat the last point)
      if (x === live.points[n - 4] && y === live.points[n - 3]) return;
    }
    live.lastT = s.t;
    live.points.push(x, y, p, s.t - live.t0);
  }

  private strokeStart(s: Sample): void {
    if (this.tools.tool.peek() === 'eraser') return this.eraseStart(s);
    const tool = this.inkTool();
    if (!tool) return; // lasso and laser arrive in later tasks
    const ink = this.tools.ink[tool].peek();
    const highlighter = tool === 'highlighter';
    this.live = {
      tool,
      pen: highlighter ? 'mono' : tool,
      size: ink.size,
      color: ink.color,
      opacity: ink.opacity,
      hold: highlighter ? new HoldDetector({ holdMs: STRAIGHTEN_HOLD_MS, anywhere: true }) : null,
      straight: false,
      points: [],
      t0: s.t,
      vx: 0,
      vy: 0,
      lastT: s.t,
    };
    this.pushSample(s);
    if (this.live.hold) {
      this.live.hold.down(s);
      this.armStraighten();
    }
    this.liveDirty = true;
    this.schedule();
  }

  private strokeMove(samples: Sample[]): void {
    if (this.erase) return this.eraseMove(samples);
    const live = this.live;
    if (!live) return;
    for (const s of samples) {
      this.pushSample(s);
      live.hold?.move(s);
    }
    // once straightened the line follows the pen from its start point
    if (live.straight) live.points = straightLine(live.points);
    else if (live.hold) this.armStraighten();
    this.liveDirty = true;
    this.schedule();
  }

  private armStraighten(): void {
    if (this.straightenTimer) clearTimeout(this.straightenTimer);
    const hold = this.live?.hold;
    if (!hold) return;
    this.straightenTimer = setTimeout(() => {
      this.straightenTimer = null;
      const live = this.live;
      if (!live || live.hold !== hold || !hold.fire()) return;
      live.straight = true;
      live.points = straightLine(live.points);
      this.liveDirty = true;
      this.schedule();
    }, hold.remaining());
  }

  private stopStraighten(): void {
    if (this.straightenTimer) clearTimeout(this.straightenTimer);
    this.straightenTimer = null;
  }

  private strokeEnd(): void {
    if (this.erase) return this.eraseEnd();
    const live = this.live;
    this.live = null;
    this.stopStraighten();
    if (!live || live.points.length === 0) return this.clearLive();
    const points = new Float32Array(live.points);
    const stroke: Stroke = {
      id: ulid(),
      pageId: this.pageId,
      tool: live.tool === 'highlighter' ? 'highlighter' : 'pen',
      pen: live.pen,
      color: live.color,
      size: live.size,
      opacity: live.opacity,
      points,
      bbox: [0, 0, 0, 0],
      z: ++this.maxZ,
      createdAt: Date.now(),
    };
    // bounds of what is actually drawn: pressure and tilt can make the outline wider than size
    stroke.bbox = inkBBox(stroke);
    const cmd: Command = { type: 'add', strokes: [stroke] };
    this.history.push(cmd);
    // durability first: the transaction is opened before anything else happens
    this.repo.apply(this.pageId, cmd, this.history.persistable());
    this.addToMemory(stroke);
    this.syncUndoState();
    // handoff: paint into the clean tiles and present them, then clear live, in this same frame.
    // A highlighter belongs beneath existing ink, so its tiles are rebuilt instead of painted over.
    if (stroke.tool === 'highlighter') this.tiles.invalidate(stroke.bbox);
    else this.tiles.drawStrokeNow(stroke);
    this.renderInk();
    this.clearLive();
  }

  private strokeCancel(): void {
    if (this.erase) {
      this.showDelta(this.erase.session.cancel());
      this.erase = null;
    }
    this.live = null;
    this.stopStraighten();
    this.clearLive();
  }

  // ---- eraser ------------------------------------------------------------

  private eraseStart(s: Sample): void {
    const { mode, size } = this.tools.eraser.peek();
    const [x, y] = screenToPage(this.view, s.x, s.y);
    this.erase = {
      session: new EraseSession(mode, eraserRadius(size, this.view.zoom)),
      x,
      y,
      sx: s.x,
      sy: s.y,
    };
    this.eraseAlong([x, y, x, y]);
  }

  private eraseMove(samples: Sample[]): void {
    const e = this.erase!;
    const path: number[] = [e.x, e.y];
    for (const s of samples) {
      const [x, y] = screenToPage(this.view, s.x, s.y);
      path.push(x, y);
      e.x = x;
      e.y = y;
      e.sx = s.x;
      e.sy = s.y;
    }
    this.eraseAlong(path);
  }

  private eraseAlong(path: number[]): void {
    const e = this.erase!;
    const r = eraserRadius(this.tools.eraser.peek().size, this.view.zoom);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i < path.length; i += 2) {
      x0 = Math.min(x0, path[i]!);
      x1 = Math.max(x1, path[i]!);
      y0 = Math.min(y0, path[i + 1]!);
      y1 = Math.max(y1, path[i + 1]!);
    }
    const near: Stroke[] = [];
    for (const id of this.grid.query([x0 - r, y0 - r, x1 + r, y1 + r])) {
      const s = this.strokes.get(id);
      if (s) near.push(s);
    }
    this.showDelta(e.session.step(path, near));
    this.liveDirty = true; // the eraser circle follows the tip
    this.schedule();
  }

  /** Hide and show strokes while a gesture is still in progress (no history, no save yet). */
  private showDelta(d: EraseDelta): void {
    for (const s of d.removed) {
      this.removeFromMemory(s);
      this.tiles.invalidate(s.bbox);
    }
    for (const s of d.added) {
      s.bbox = inkBBox(s); // fragments come with point bounds; use the drawn ink's
      this.addToMemory(s);
      this.tiles.invalidate(s.bbox);
    }
    if (d.removed.length || d.added.length) {
      this.inkDirty = true;
      this.schedule();
    }
  }

  private eraseEnd(): void {
    const cmd = this.erase!.session.finish();
    this.erase = null;
    this.clearLive();
    if (cmd) {
      this.history.push(cmd);
      this.repo.apply(this.pageId, cmd, this.history.persistable());
      this.syncUndoState();
    }
    if (this.tools.eraser.peek().switchBack) this.tools.select(this.tools.previous());
  }

  private addToMemory(s: Stroke): void {
    this.strokes.set(s.id, s);
    this.grid.insert(s.id, s.bbox);
    if (s.z > this.maxZ) this.maxZ = s.z;
  }

  private removeFromMemory(s: Stroke): void {
    this.strokes.delete(s.id);
    this.grid.remove(s.id);
    dropOutline(s.id);
  }

  private applyCommand(cmd: Command): void {
    const removed = cmd.type === 'add' ? [] : cmd.type === 'remove' ? cmd.strokes : cmd.removed;
    const added = cmd.type === 'add' ? cmd.strokes : cmd.type === 'replace' ? cmd.added : [];
    this.repo.apply(this.pageId, cmd, this.history.persistable());
    for (const s of removed) {
      this.removeFromMemory(s);
      this.tiles.invalidate(s.bbox);
    }
    for (const s of added) {
      this.addToMemory(s);
      this.tiles.invalidate(s.bbox);
    }
    this.syncUndoState();
    this.inkDirty = true;
    this.schedule();
  }

  private syncUndoState(): void {
    this.canUndo.value = this.history.canUndo;
    this.canRedo.value = this.history.canRedo;
  }

  // ---- gestures and view -------------------------------------------------

  private onGesture(g: GestureEvent): void {
    switch (g.type) {
      case 'undo':
        this.gestureUndoAt = this.undo() ? performance.now() : -Infinity;
        return;
      case 'redo':
        return this.redo();
      case 'fit':
        // A double tap's first tap was read as undo before the second arrived: put that step back.
        if (performance.now() - this.gestureUndoAt < FIT_REVERTS_UNDO_MS) this.redo();
        this.gestureUndoAt = -Infinity;
        return this.fit();
      case 'pan':
        return this.setView(panBy(this.view, g.dx, g.dy));
      case 'pinch': {
        const r = this.layers.live.getBoundingClientRect();
        return this.setView(zoomAt(this.view, g.cx - r.left, g.cy - r.top, g.factor));
      }
    }
  }

  /** Fit all ink on screen (or reset to 100% at the origin on an empty page). */
  fit(): void {
    const { w, h } = this.layers.size;
    if (this.strokes.size === 0 || !w || !h) return this.setView({ x: 0, y: 0, zoom: 1 });
    const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of this.strokes.values()) {
      b[0] = Math.min(b[0], s.bbox[0]);
      b[1] = Math.min(b[1], s.bbox[1]);
      b[2] = Math.max(b[2], s.bbox[2]);
      b[3] = Math.max(b[3], s.bbox[3]);
    }
    const pad = 48;
    const zoom = Math.min(
      Math.max(Math.min((w - pad * 2) / (b[2] - b[0]), (h - pad * 2) / (b[3] - b[1])), 0.1),
      4,
    );
    const cx = (b[0] + b[2]) / 2;
    const cy = (b[1] + b[3]) / 2;
    this.setView({ x: cx - w / 2 / zoom, y: cy - h / 2 / zoom, zoom });
  }

  private setView(v: View): void {
    this.view = v;
    this.zoom.value = v.zoom;
    this.viewDirty = true;
    this.inkDirty = true;
    this.paperDirty = true;
    if (this.live) this.liveDirty = true;
    this.schedule();
  }

  private saveViewIfDirty(): void {
    if (!this.viewDirty) return;
    this.viewDirty = false;
    void this.repo.saveView({
      notebookId: this.notebookId,
      pageId: this.pageId,
      x: this.view.x,
      y: this.view.y,
      zoom: this.view.zoom,
    });
  }

  private onHide = (e: Event): void => {
    if (e.type === 'pagehide' || document.visibilityState === 'hidden') {
      this.viewDirty = true;
      this.saveViewIfDirty();
      // a stroke whose pointerup iOS swallowed while hiding would leave the pen "down" forever
      this.router.reset();
      // the app may be killed while hidden: retry any failed saves now instead of after backoff
      this.repo.retryNow();
    }
  };

  // ---- rendering ---------------------------------------------------------

  private makeTiles(): void {
    this.tiles = new TileCache({
      budgetBytes: TILE_BUDGET_BYTES,
      dpr: this.layers.dpr,
      query: (b) => this.grid.query(b),
      draw: (ctx, ids) => {
        const list: Stroke[] = [];
        for (const id of ids) {
          const s = this.strokes.get(id);
          if (s) list.push(s);
        }
        paintStrokes(ctx, list, this.dark);
      },
    });
    this.inkDirty = true;
  }

  private schedule(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (): void => {
    this.raf = 0;
    if (this.paperDirty) this.renderPaper();
    if (this.inkDirty) this.renderInk();
    if (this.liveDirty) this.renderLive();
  };

  private onSchemeChange = (): void => {
    this.paperDirty = true;
    // default ink changes shade with the theme
    this.tiles.invalidateAll();
    this.inkDirty = true;
    this.schedule();
  };

  /** Dotted paper: a dot every 24 page units, doubling the step when dots would crowd under 12px. */
  private renderPaper(): void {
    this.paperDirty = false;
    const { bgCtx, bg, dpr, size } = this.layers;
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    bgCtx.clearRect(0, 0, bg.width, bg.height);
    const { x, y, zoom } = this.view;
    let step = 24;
    while (step * zoom < 12) step *= 2;
    const r = Math.min(1.5, Math.max(0.9, zoom * 1.1)) * dpr;
    const x0 = Math.floor(x / step) * step;
    const y0 = Math.floor(y / step) * step;
    const x1 = x + size.w / zoom;
    const y1 = y + size.h / zoom;
    bgCtx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--paper-dot').trim();
    bgCtx.beginPath();
    for (let py = y0; py <= y1; py += step) {
      const sy = (py - y) * zoom * dpr;
      for (let px = x0; px <= x1; px += step) {
        const sx = (px - x) * zoom * dpr;
        bgCtx.moveTo(sx + r, sy);
        bgCtx.arc(sx, sy, r, 0, Math.PI * 2);
      }
    }
    bgCtx.fill();
  }

  private renderInk(): void {
    this.inkDirty = this.tiles.render(this.layers.inkCtx, this.view, this.layers.size);
    if (this.inkDirty) this.schedule();
  }

  private clearLive(): void {
    const { liveCtx, live } = this.layers;
    liveCtx.setTransform(1, 0, 0, 1, 0, 0);
    liveCtx.clearRect(0, 0, live.width, live.height);
    this.liveDirty = false;
  }

  private renderLive(): void {
    this.liveDirty = false;
    const l = this.live;
    const { liveCtx, dpr } = this.layers;
    liveCtx.setTransform(1, 0, 0, 1, 0, 0);
    liveCtx.clearRect(0, 0, this.layers.live.width, this.layers.live.height);
    if (this.erase) return this.drawEraserCircle(this.erase.sx, this.erase.sy);
    if (!l || l.points.length === 0) return;
    const pts = l.points.slice();
    // one frame (~16 ms) of linear prediction, replaced by real samples on the next event
    const n = pts.length;
    if (n >= 8 && (l.vx || l.vy)) {
      const z = this.view.zoom;
      pts.push(pts[n - 4]! + (l.vx * 16) / z, pts[n - 3]! + (l.vy * 16) / z, pts[n - 2]!, pts[n - 1]! + 16);
    }
    const temp = {
      tool: l.tool === 'highlighter' ? 'highlighter' : 'pen',
      pen: l.pen,
      size: l.size,
      points: new Float32Array(pts),
    } as Stroke;
    const z = this.view.zoom * dpr;
    liveCtx.setTransform(z, 0, 0, z, -this.view.x * z, -this.view.y * z);
    liveCtx.globalAlpha = l.opacity;
    liveCtx.fillStyle = displayColor(l.color, this.dark);
    liveCtx.fill(outlineToPath(strokeOutline(temp, false)));
    liveCtx.globalAlpha = 1;
  }

  /** Hairline circle the size of the eraser, centred on the tip (screen px). */
  private drawEraserCircle(sx: number, sy: number): void {
    const { liveCtx, dpr } = this.layers;
    const r = this.tools.eraser.peek().size / 2;
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.lineWidth = 1;
    liveCtx.strokeStyle =
      getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim() || '#5e554a';
    liveCtx.beginPath();
    liveCtx.arc(sx, sy, r, 0, Math.PI * 2);
    liveCtx.stroke();
  }

  // ---- e2e -----------------------------------------------------------------

  private exposeTestHook(): void {
    (window as unknown as { __inkpad: unknown }).__inkpad = {
      strokeCount: () => this.strokes.size,
      strokes: () =>
        [...this.strokes.values()].map((s) => ({
          id: s.id,
          tool: s.tool,
          pen: s.pen,
          color: s.color,
          opacity: s.opacity,
          z: s.z,
          points: Array.from(s.points),
        })),
      outline: (id: ID) => {
        const s = this.strokes.get(id);
        return s ? cachedOutline(s) : null;
      },
      view: () => ({ ...this.view }),
      saveStatus: () => this.opts.saveStatus.peek(),
      flush: () => this.repo.flush(),
      setPen: (p: PenKind) => this.tools.select(p),
      setTool: (t: Parameters<ToolState['select']>[0]) => this.tools.select(t),
      tool: () => this.tools.tool.peek(),
      setEraser: (patch: Partial<ReturnType<ToolState['eraser']['peek']>>) =>
        (this.tools.eraser.value = { ...this.tools.eraser.peek(), ...patch }),
      undo: () => this.undo(),
      setInk: (t: InkToolId, patch: Parameters<ToolState['setInk']>[1]) => this.tools.setInk(t, patch),
    };
  }
}
