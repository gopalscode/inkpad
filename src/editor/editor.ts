import { signal, type Signal } from '../app/signal';
import { normalizePaper, paperMarks, type PaperSpec } from '../canvas/paper';
import { formatRoute } from '../app/route';
import { SpatialGrid } from '../canvas/grid';
import { createLayers, type Layers } from '../canvas/layers';
import { TileCache } from '../canvas/tiles';
import { pageToScreen, panBy, screenToPage, zoomAt, type View } from '../canvas/viewport';
import {
  cachedOutline,
  dropOutline,
  inkBBox,
  outlineToPath,
  seedOutline,
  strokeOutline,
  translateOutline,
} from '../ink/outline';
import { capturePressure } from '../ink/pens';
import { paintElements, paintItem } from '../ink/paint';
import { placedShape, recognizedItem } from '../items/shapes';
import { placeStamp, type StampDef } from '../stamps/build';
import { DEFAULT_TEXT_W, LINE_HEIGHT, TEXT_PAD, textBoxHeight } from '../items/text';
import {
  addCol,
  addRow,
  colBorderAt,
  emptyTable,
  fitRows,
  resizeCol,
  tableCellAt,
  tableMeasure,
  tableSize,
} from '../items/table';
import { recognize } from '../ink/recognize';
import {
  isItem,
  type Element,
  type Item,
  type ShapeItem,
  type TableItem,
  type TextData,
  type TextItem,
} from '../items/types';
import { itemBBox, itemHit } from '../items/geometry';
import { HoldDetector } from '../input/hold';
import { displayColor } from '../tools/palette';
import { INK_TOOLS, type InkToolId, type ToolState } from '../tools/state';
import { drawnFar, straightLine } from '../tools/straighten';
import { EraseSession, eraserRadius, type EraseDelta } from '../tools/eraser';
import { applyMatrix } from '../tools/transform';
import { VanishingInk } from '../tools/laser';
import {
  nearEdge,
  onRuler,
  projectToEdge,
  RULER_LENGTH,
  RULER_WIDTH,
  rulerDegrees,
  rulerFromTwoFingers,
  snapAngle,
  type Ruler,
} from '../tools/ruler';
import { rectPolygon, selectByLasso, selectionBBox } from '../tools/lasso';
import { corners, dragMatrix, hitHandle, rotateKnob, type Handle } from '../tools/selectDrag';
import {
  applyPoint,
  compose,
  IDENTITY,
  invertMatrix,
  isIdentity,
  translate,
  type Matrix,
} from '../model/matrix';
import { effect } from '../app/signal';
import type { GestureEvent } from '../input/gestures';
import { PointerRouter, type HoldSession, type Sample } from '../input/router';
import { suppressSystemGestures } from '../input/suppress';
import { History } from '../model/history';
import { type BBox, type Command, type ID, type PenKind, type Stroke } from '../model/types';
import { ulid } from '../model/ulid';
import type { PageRepo, SaveStatus } from '../storage/repo';

/** The rest of a held Pencil contact, in client CSS px. */
export interface ClientHoldSession {
  move(x: number, y: number): void;
  end(x: number, y: number): void;
  cancel(): void;
}

/** What the Insert menu can arm the next press to place. */
export type PlaceKind = 'shape' | 'text' | 'table' | 'stamp';

/** A text box, or one cell of a table, to type into. */
export type EditTarget =
  | { item: TextItem; draft: boolean; cell?: undefined }
  | { item: TableItem; cell: [number, number]; draft: false };

export interface EditorInit {
  notebookId: ID;
  pageId: ID;
  view: View;
  tools: ToolState;
  strokes: Stroke[];
  items?: Item[];
  history: { entries: Command[]; cursor: number };
  paper?: PaperSpec;
}

/** iPad Safari kills tabs well before 256 MB of canvas; 96 MB is ~384 tiles, about 4 screens. */
const TILE_BUDGET_BYTES = 96 * 1024 * 1024;
/** A fit this soon after a gesture undo is the second tap of a double tap. */
const FIT_REVERTS_UNDO_MS = 400;
const VIEW_SAVE_MS = 2000;
/** A placing drag shorter than this (screen px) is a tap: the shape gets its default size. */
const PLACE_TAP_PX = 8;
/** New text and table text size, page units. */
const TEXT_SIZE = 18;
const TABLE_TEXT_SIZE = 16;
/** How near a table's column border (screen px) a press grabs it. */
const COL_GRAB_PX = 8;
/** How many recently placed diagrams the picker keeps on top. */
const STAMP_RECENTS = 8;
/** A pen press this near a ruler edge (screen px) follows it; two fingers this near grab it. */
const RULER_GRAB_PX = 16;
/** Ticks every this many page units, a longer one every fifth. */
const RULER_TICK = 10;
const RULER_ANGLE_SHOW_MS = 700;
/** Highlighter: hold still this long while drawing and the line straightens (as in Apple Notes). */
const STRAIGHTEN_HOLD_MS = 400;
/** A pen resting this long after drawing snaps the drawing to a clean shape (SPEC §5). */
const SNAP_HOLD_MS = 500;
/** A highlighter line must reach this far (screen px) before a hold straightens it. */
const STRAIGHTEN_MIN_PX = 12;
/** Laser: our own warm red, a constant 5 px on screen at any zoom. */
const LASER_COLOR = '#ff4b3a';
const LASER_WIDTH_PX = 5;
const HOVER_HIDE_MS = 300;

interface LiveStroke {
  tool: InkToolId | 'laser';
  pen: PenKind;
  size: number;
  color: string;
  opacity: number;
  /** Detects a resting tip: the highlighter straightens, a pen snaps to a shape. */
  hold: HoldDetector | null;
  straight: boolean;
  /** A pen stroke recognised as a shape: lifting places this item instead of the ink. */
  snap: ShapeItem | null;
  /** The ruler edge this stroke follows (-1 top, 1 bottom), or 0. */
  edge: -1 | 0 | 1;
  points: number[]; // page units: x, y, p, t
  t0: number;
  /** Screen-space velocity of the last segment, px/ms, for the one-frame prediction. */
  vx: number;
  vy: number;
  lastT: number;
}

export class Editor {
  readonly tools: ToolState;
  /** The selection's box in client CSS px for the action bar (count 0 = paste point), or null. */
  readonly selection = signal<{ x: number; y: number; w: number; h: number; count: number } | null>(null);
  readonly canPaste = signal(false);
  /** What the next press places instead of drawing (chosen from the Insert menu), or null. */
  readonly placing = signal<PlaceKind | null>(null);
  /** The ruler on the page, or null when it is put away. */
  readonly ruler = signal<Ruler | null>(null);
  /** Bumps whenever the view moves, so overlays (the text editor) can follow it. */
  readonly viewVersion = signal(0);
  /** Set by the text editor: opens it on a text box or a table cell. A draft is not on the page yet. */
  textHandler: ((target: EditTarget) => void) | null = null;
  /** Saves and puts away an open text box; set by the text editor. */
  textClose: (() => void) | null = null;
  readonly paper: Signal<PaperSpec>;
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  readonly zoom = signal(1);

  private layers: Layers;
  private stage: HTMLElement;
  private router: PointerRouter;
  private gestureUndoAt = -Infinity;
  private unsuppress: () => void;
  /** Everything on the page, ink and items, by id. */
  private elements = new Map<ID, Element>();
  private grid = new SpatialGrid(256);
  private tiles!: TileCache;
  private history: History;
  private view: View;
  private maxZ = 0;
  private live: LiveStroke | null = null;
  private straightenTimer: ReturnType<typeof setTimeout> | null = null;
  /** The eraser gesture in progress: last page point and the tip in screen px (for its circle). */
  private erase: { session: EraseSession; x: number; y: number; sx: number; sy: number } | null = null;
  /** Lasso being drawn, page units (rect mode keeps the start and the current corner). */
  private lasso: { rect: boolean; path: number[] } | null = null;
  private sel: { ids: ID[]; bbox: BBox } | null = null;
  private selDrag: { handle: Handle; start: [number, number]; matrix: Matrix } | null = null;
  /** Strokes being dragged: drawn on the live layer, left out of the tiles. */
  private hidden = new Set<ID>();
  /** A shape being dragged out: press and current point, page units. */
  private placeDrag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Two fingers that came down on the ruler carry it instead of moving the page. */
  private rulerGrab = false;
  /** The ruler's turn before settling on 0°/45°/90°, so a snap never sticks. */
  private rulerAngle = 0;
  private rulerTurning: ReturnType<typeof setTimeout> | null = null;
  /** The diagram the next press places, with its settings. */
  private stamp: { def: StampDef; params: Record<string, number> } | null = null;
  /** Rows and columns for the next table placed. */
  private tableShape = { rows: 3, cols: 3 };
  /** A table column border being dragged: the table, the column, and the page x it started at. */
  private colDrag: { id: ID; col: number; x0: number; width: number; preview: TableItem } | null = null;
  private clipboard: Element[] = [];
  private pasteAt: [number, number] | null = null;
  private stopToolWatch: () => void;
  private laser: VanishingInk;
  private stopLaserWatch: () => void;
  private hoverAt: Sample | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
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
    this.paper = signal(init.paper ?? normalizePaper(null));
    this.laser = new VanishingInk(this.tools.laser.peek().delayMs);
    this.stopLaserWatch = effect(() => this.laser.setDelay(this.tools.laser.value.delayMs));
    this.view = { ...init.view };
    this.zoom.value = this.view.zoom;
    this.history = new History(init.history.entries, init.history.cursor);
    for (const s of init.strokes) this.addToMemory(s);
    for (const it of init.items ?? []) this.addToMemory(it);
    this.syncUndoState();

    this.stage = document.createElement('div');
    this.stage.className = 'stage';
    this.stage.setAttribute('aria-label', 'Drawing canvas');
    host.appendChild(this.stage);
    this.layers = createLayers(this.stage);
    this.makeTiles();
    // Text painted before a web font arrives uses the fallback's glyphs, and a box that crosses a
    // tile seam then shows two fonts side by side: repaint everything once fonts are in.
    document.fonts?.addEventListener('loadingdone', this.onFontsLoaded);
    void document.fonts?.ready.then(this.onFontsLoaded);
    this.unsuppress = suppressSystemGestures(this.stage);
    // switching tools drops the selection, as in Notes
    let firstRun = true;
    this.stopToolWatch = effect(() => {
      void this.tools.tool.value;
      if (!firstRun) this.clearSelection();
      firstRun = false;
    });

    this.router = new PointerRouter(
      this.layers.live,
      {
        strokeStart: (s) => this.strokeStart(s),
        strokeMove: (ss) => this.strokeMove(ss),
        strokeEnd: () => this.strokeEnd(),
        strokeCancel: () => this.strokeCancel(),
        gesture: (g) => this.onGesture(g),
        hover: (s) => this.onHover(s),
        hold: (s) => this.onHold(s),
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

  private onFontsLoaded = (): void => {
    this.tiles.invalidateAll();
    this.inkDirty = true;
    this.schedule();
  };

  destroy(): void {
    document.fonts?.removeEventListener('loadingdone', this.onFontsLoaded);
    cancelAnimationFrame(this.raf);
    clearInterval(this.viewTimer);
    this.resizeObserver.disconnect();
    this.colorScheme.removeEventListener('change', this.onSchemeChange);
    this.router.destroy();
    this.unsuppress();
    this.stopToolWatch();
    this.stopLaserWatch();
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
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
    this.textClose?.();
    const cmd = this.history.undo();
    if (cmd) this.applyCommand(cmd);
    return cmd !== undefined && cmd !== null;
  }

  redo(): void {
    this.textClose?.();
    const cmd = this.history.redo();
    if (cmd) this.applyCommand(cmd);
  }

  // ---- strokes -----------------------------------------------------------

  private pushSample(s: Sample): void {
    const live = this.live!;
    let [x, y] = screenToPage(this.view, s.x, s.y);
    // a stroke begun on a ruler edge runs along it for its whole length
    const ruler = this.ruler.peek();
    if (live.edge && ruler) [x, y] = projectToEdge(ruler, live.edge, x, y);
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
    this.textClose?.();
    if (this.placing.peek()) return this.placeStart(s);
    if (this.colDragStart(s)) return;
    if (this.sel) {
      const h = hitHandle(this.sel.bbox, IDENTITY, this.view, s.x, s.y);
      if (h) return this.selDragStart(h, s);
    }
    if (this.sel || this.pasteAt) this.clearSelection();
    const t = this.tools.tool.peek();
    if (t === 'eraser') return this.eraseStart(s);
    if (t === 'lasso') return this.lassoStart(s);
    const tool: InkToolId | 'laser' | null = t === 'laser' ? 'laser' : this.inkTool();
    if (!tool) return;
    const ink =
      tool === 'laser'
        ? { size: LASER_WIDTH_PX, color: LASER_COLOR, opacity: 1 }
        : this.tools.ink[tool].peek();
    const highlighter = tool === 'highlighter';
    this.live = {
      tool,
      pen: highlighter || tool === 'laser' ? 'mono' : tool,
      size: ink.size,
      color: ink.color,
      opacity: ink.opacity,
      hold:
        tool === 'laser'
          ? null
          : new HoldDetector({ holdMs: highlighter ? STRAIGHTEN_HOLD_MS : SNAP_HOLD_MS, anywhere: true }),
      straight: false,
      snap: null,
      edge: this.rulerEdgeAt(s),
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
    if (this.placeDrag) return this.placeMove(samples.at(-1)!);
    if (this.colDrag) return this.colDragMove(samples.at(-1)!);
    if (this.erase) return this.eraseMove(samples);
    if (this.selDrag) return this.selDragMove(samples.at(-1)!);
    if (this.lasso) return this.lassoMove(samples);
    const live = this.live;
    if (!live || live.snap) return; // a snapped shape stays as recognised until the lift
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
      if (!live || live.hold !== hold) return;
      // resting before the line is drawn is not a hold (the next move re-arms)
      if (!drawnFar(live.points, STRAIGHTEN_MIN_PX / this.view.zoom) || !hold.fire()) return;
      if (live.tool === 'highlighter') {
        live.straight = true;
        live.points = straightLine(live.points);
      } else {
        // a pen: a recognised shape replaces the ink; anything else stays as drawn
        const shape = recognize(live.points);
        if (!shape) return;
        live.snap = recognizedItem(shape, { color: live.color, width: live.size, fill: 'none' }, this.pageId);
      }
      this.liveDirty = true;
      this.schedule();
    }, hold.remaining());
  }

  private stopStraighten(): void {
    if (this.straightenTimer) clearTimeout(this.straightenTimer);
    this.straightenTimer = null;
  }

  private strokeEnd(): void {
    if (this.placeDrag) return this.placeEnd();
    if (this.colDrag) return this.colDragEnd();
    if (this.erase) return this.eraseEnd();
    if (this.selDrag) return this.selDragEnd();
    if (this.lasso) return this.lassoEnd();
    const live = this.live;
    this.live = null;
    this.stopStraighten();
    if (!live || live.points.length === 0) return this.clearLive();
    if (live.tool === 'laser') {
      // vanishing ink: never saved, never in history
      this.laser.add(live.points, performance.now());
      this.liveDirty = true;
      this.schedule();
      return;
    }
    if (live.snap) {
      this.commit({ type: 'add', strokes: [{ ...live.snap, z: ++this.maxZ }] });
      this.clearLive();
      return;
    }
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

  /** Set by the hold ring: opens it at a client point and follows the rest of the contact. */
  holdHandler: ((x: number, y: number) => ClientHoldSession) | null = null;

  /** A still Pencil opens the tool ring, except while pointing with the laser or dragging a selection. */
  private onHold(s: Sample): HoldSession | null {
    if (!this.holdHandler || this.selDrag || this.placing.peek() || this.tools.tool.peek() === 'laser')
      return null;
    this.strokeCancel();
    const r = this.layers.live.getBoundingClientRect();
    const ring = this.holdHandler(r.left + s.x, r.top + s.y);
    return {
      move: (p) => ring.move(r.left + p.x, r.top + p.y),
      end: (p) => ring.end(r.left + p.x, r.top + p.y),
      cancel: () => ring.cancel(),
    };
  }

  private strokeCancel(): void {
    this.placeDrag = null;
    if (this.colDrag) this.unhide();
    this.colDrag = null;
    if (this.selDrag) {
      this.selDrag = null;
      this.unhide();
      this.updateSelectionSignal();
    }
    this.lasso = null;
    if (this.erase) {
      this.showDelta(this.erase.session.cancel());
      this.erase = null;
    }
    this.live = null;
    this.stopStraighten();
    this.clearLive();
  }

  // ---- placing shapes ------------------------------------------------------

  /**
   * Arm the next press (pen) or tap (finger) to place a shape, a text box or a table. The shape's
   * kind and fill come from the tool state; a table's size is given here.
   */
  beginPlace(kind: PlaceKind, table?: { rows: number; cols: number }): void {
    this.clearSelection();
    if (table) this.tableShape = table;
    this.placing.value = kind;
  }

  cancelPlace(): void {
    this.placing.value = null;
    this.placeDrag = null;
    this.liveDirty = true;
    this.schedule();
  }

  private placeStart(s: Sample): void {
    this.clearSelection();
    const [x, y] = screenToPage(this.view, s.x, s.y);
    this.placeDrag = { x0: x, y0: y, x1: x, y1: y };
    this.liveDirty = true;
    this.schedule();
  }

  private placeMove(s: Sample): void {
    [this.placeDrag!.x1, this.placeDrag!.y1] = screenToPage(this.view, s.x, s.y);
    this.liveDirty = true;
    this.schedule();
  }

  /** The shape the drag so far would place; a drag shorter than 8 screen px counts as a tap. */
  private placedNow(): ShapeItem {
    const d = this.placeDrag!;
    const tap = Math.hypot(d.x1 - d.x0, d.y1 - d.y0) * this.view.zoom < PLACE_TAP_PX;
    const ink = this.tools.ink[this.lastInkTool()].peek();
    const { kind, fill } = this.tools.shape.peek();
    const style = { color: ink.color, width: Math.max(2, ink.size), fill };
    return tap
      ? placedShape(kind, style, d.x0, d.y0, d.x0, d.y0, this.pageId)
      : placedShape(kind, style, d.x0, d.y0, d.x1, d.y1, this.pageId);
  }

  private placeEnd(): void {
    const d = this.placeDrag!;
    if (this.placing.peek() !== 'shape') {
      this.placeDrag = null;
      return this.placeAt(d.x0, d.y0);
    }
    const item = { ...this.placedNow(), z: ++this.maxZ };
    this.placeDrag = null;
    this.placing.value = null;
    this.commit({ type: 'add', strokes: [item] });
    this.setSelection([item.id]);
  }

  /** Arm the next press (pen) or tap (finger) to place a diagram, centred where it lands. */
  beginStamp(def: StampDef, params: Record<string, number>): void {
    this.clearSelection();
    this.stamp = { def, params };
    const recents = this.tools.stampRecents.peek().filter((id) => id !== def.id);
    this.tools.stampRecents.value = [def.id, ...recents].slice(0, STAMP_RECENTS);
    this.placing.value = 'stamp';
  }

  /** Place what is armed at a page point: a shape at its default size, a text box, or a table. */
  private placeAt(x: number, y: number): void {
    const kind = this.placing.peek();
    this.placing.value = null;
    this.liveDirty = true;
    this.schedule();
    if (kind === 'stamp' && this.stamp) {
      const { def, params } = this.stamp;
      const color = this.tools.ink[this.lastInkTool()].peek().color;
      const items = placeStamp(def, params, x, y, { color, width: 2 }, this.pageId).map((it) => ({
        ...it,
        z: ++this.maxZ,
      }));
      this.commit({ type: 'add', strokes: items });
      return this.setSelection(items.map((it) => it.id));
    }
    if (kind === 'shape') {
      this.placeDrag = { x0: x, y0: y, x1: x, y1: y };
      const item = { ...this.placedNow(), z: ++this.maxZ };
      this.placeDrag = null;
      this.commit({ type: 'add', strokes: [item] });
      return this.setSelection([item.id]);
    }
    const color = this.tools.ink[this.lastInkTool()].peek().color;
    if (kind === 'table') {
      const data = emptyTable(this.tableShape.rows, this.tableShape.cols, color, TABLE_TEXT_SIZE);
      const { w, h } = tableSize(data);
      const item: TableItem = { ...this.newItemBase(x, y, w, h), kind: 'table', data };
      item.bbox = itemBBox(item);
      this.commit({ type: 'add', strokes: [item] });
      return this.setSelection([item.id]);
    }
    if (kind === 'text') {
      const data: TextData = {
        text: '',
        font: 'sans',
        size: TEXT_SIZE,
        color,
        bold: false,
        italic: false,
        code: false,
      };
      // the press marks where the first line starts, as in a document
      const item: TextItem = {
        ...this.newItemBase(
          x - TEXT_PAD,
          y - (TEXT_SIZE * LINE_HEIGHT) / 2 - TEXT_PAD,
          DEFAULT_TEXT_W,
          textBoxHeight(1, TEXT_SIZE),
        ),
        kind: 'text',
        data,
      };
      item.bbox = itemBBox(item);
      this.textHandler?.({ item, draft: true });
    }
  }

  private newItemBase(x: number, y: number, w: number, h: number) {
    return {
      id: ulid(),
      pageId: this.pageId,
      w,
      h,
      transform: translate(x, y),
      bbox: [0, 0, 0, 0] as BBox,
      z: ++this.maxZ,
      createdAt: Date.now(),
    };
  }

  /** A one-finger tap: places what is armed, or opens the text box or table cell under it. */
  private tapAt(clientX: number, clientY: number): void {
    this.textClose?.();
    const r = this.layers.live.getBoundingClientRect();
    const [x, y] = screenToPage(this.view, clientX - r.left, clientY - r.top);
    if (this.placing.peek()) return this.placeAt(x, y);
    const target = this.editableAt(x, y);
    if (target) {
      this.clearSelection();
      this.textHandler?.(target);
    }
  }

  /** The topmost text box or table cell at a page point. */
  private editableAt(x: number, y: number): EditTarget | null {
    let best: Item | null = null;
    for (const id of this.grid.query([x - 1, y - 1, x + 1, y + 1])) {
      const e = this.elements.get(id);
      if (!e || !isItem(e) || e.kind === 'shape' || !itemHit(e, x, y, 0)) continue;
      if (!best || e.z > best.z) best = e;
    }
    if (!best) return null;
    if (best.kind === 'text') return { item: best, draft: false };
    const [u, v] = applyPoint(invertMatrix(best.transform), x, y);
    const cell = tableCellAt(best.data, u, v);
    return cell ? { item: best, cell, draft: false } : null;
  }

  /** Open the editor on the one selected text box or table (its first cell). */
  editSelection(): void {
    const one = this.selected();
    const it = one.length === 1 && isItem(one[0]!) ? one[0] : null;
    if (!it || it.kind === 'shape') return;
    this.clearSelection();
    this.textHandler?.(
      it.kind === 'text' ? { item: it, draft: false } : { item: it, cell: [0, 0], draft: false },
    );
  }

  /** Whether the selection is one text box or table, which can be typed into. */
  selectionEditable(): boolean {
    const one = this.selected();
    return one.length === 1 && isItem(one[0]!) && one[0].kind !== 'shape';
  }

  /** The one selected table, if exactly one table is selected. */
  selectedTable(): TableItem | null {
    const one = this.selected();
    return one.length === 1 && isItem(one[0]!) && one[0].kind === 'table' ? one[0] : null;
  }

  /** Add a row at the bottom or a column at the right of the selected table, as one undo step. */
  growTable(what: 'row' | 'col'): void {
    const t = this.selectedTable();
    if (!t) return;
    const data = what === 'row' ? addRow(t.data, t.data.rows.length) : addCol(t.data, t.data.cols.length);
    this.updateItem(t, { data, ...tableSize(data) });
  }

  /**
   * Save an item's new data and box as one undo step. A draft (a text box not on the page yet)
   * is added instead; returns the item as it now stands.
   */
  commitItem(prev: Item, next: { data: Item['data']; w: number; h: number }, draft: boolean): Item {
    if (draft) {
      const item = { ...prev, ...next, z: ++this.maxZ } as Item;
      item.bbox = itemBBox(item);
      this.commit({ type: 'add', strokes: [item] });
      return item;
    }
    this.updateItem(prev, next);
    return this.elements.get(prev.id) as Item;
  }

  /** Remove an item (an emptied text box) as one undo step. */
  removeItem(item: Item): void {
    const cur = this.elements.get(item.id);
    if (cur) this.commit({ type: 'remove', strokes: [cur] });
  }

  /** The item as it stands now (after undo or redo it may have changed or gone). */
  itemById(id: ID): Item | null {
    const e = this.elements.get(id);
    return e && isItem(e) ? e : null;
  }

  private updateItem(prev: Item, next: { data: Item['data']; w: number; h: number }): void {
    this.commit({
      type: 'style',
      ids: [prev.id],
      before: [{ data: prev.data, w: prev.w, h: prev.h }],
      after: [next],
    });
  }

  /** Stage CSS px from an item's local units: the view, then the item's own transform. */
  itemScreenMatrix(item: Item): Matrix {
    const z = this.view.zoom;
    return compose([z, 0, 0, z, -this.view.x * z, -this.view.y * z], item.transform);
  }

  /** Where overlays such as the text editor go: over the canvas, under the toolbar. */
  get overlayHost(): HTMLElement {
    return this.stage;
  }

  // ---- ruler -------------------------------------------------------------------

  /** Show the ruler across the middle of the screen, or put it away. */
  toggleRuler(): void {
    if (this.ruler.peek()) this.ruler.value = null;
    else {
      const { w, h } = this.layers.size;
      const [x, y] = screenToPage(this.view, w / 2, h / 2);
      this.rulerAngle = 0;
      this.ruler.value = { x, y, angle: 0, length: RULER_LENGTH, width: RULER_WIDTH };
    }
    this.liveDirty = true;
    this.schedule();
  }

  /** The ruler edge a pen press lands near (16 screen px), when the ruler is out. */
  private rulerEdgeAt(s: Sample): -1 | 0 | 1 {
    const r = this.ruler.peek();
    if (!r) return 0;
    const [x, y] = screenToPage(this.view, s.x, s.y);
    return nearEdge(r, x, y, RULER_GRAB_PX / this.view.zoom);
  }

  private moveRuler(g: { start: boolean; prev: [number, number][]; next: [number, number][] }): void {
    const r = this.ruler.peek();
    const rect = this.layers.live.getBoundingClientRect();
    const toPage = ([x, y]: [number, number]) => screenToPage(this.view, x - rect.left, y - rect.top);
    const prev = g.prev.map(toPage) as [[number, number], [number, number]];
    const next = g.next.map(toPage) as [[number, number], [number, number]];
    if (g.start) {
      const pad = RULER_GRAB_PX / this.view.zoom;
      this.rulerGrab = !!r && prev.some(([x, y]) => onRuler(r, x, y, pad));
      if (r) this.rulerAngle = r.angle;
    }
    if (!this.rulerGrab || !r) return;
    const moved = rulerFromTwoFingers(prev, next, { ...r, angle: this.rulerAngle });
    this.rulerAngle = moved.angle;
    this.ruler.value = { ...moved, angle: snapAngle(moved.angle) };
    // the angle shows while turning and a moment after
    if (this.rulerTurning) clearTimeout(this.rulerTurning);
    this.rulerTurning = setTimeout(() => {
      this.rulerTurning = null;
      this.liveDirty = true;
      this.schedule();
    }, RULER_ANGLE_SHOW_MS);
    this.liveDirty = true;
    this.schedule();
  }

  /** A translucent straightedge with ticks along both edges, and its angle while it turns. */
  private drawRuler(): void {
    const r = this.ruler.peek()!;
    const { liveCtx: ctx, dpr } = this.layers;
    const z = this.view.zoom * dpr;
    ctx.setTransform(z, 0, 0, z, -this.view.x * z, -this.view.y * z);
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.angle);
    const [hl, hw] = [r.length / 2, r.width / 2];
    const ink = this.cssVar('--text');
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, r.length, r.width, 6);
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1 / this.view.zoom;
    ctx.stroke();
    ctx.beginPath();
    for (let u = -hl + RULER_TICK; u < hl; u += RULER_TICK) {
      const n = Math.round((u + hl) / RULER_TICK);
      const len = n % 5 === 0 ? 12 : 6;
      ctx.moveTo(u, -hw);
      ctx.lineTo(u, -hw + len);
      ctx.moveTo(u, hw);
      ctx.lineTo(u, hw - len);
    }
    ctx.stroke();
    if (this.rulerTurning) {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = ink;
      ctx.font = `500 ${14 / this.view.zoom}px ${this.cssVar('--font-ui') || 'system-ui'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${rulerDegrees(r.angle)}°`, 0, 0);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---- table column borders --------------------------------------------------

  /** A press on a column border of the one selected table starts resizing that column. */
  private colDragStart(s: Sample): boolean {
    const t = this.selectedTable();
    if (!t) return false;
    const [x, y] = screenToPage(this.view, s.x, s.y);
    const [u, v] = applyPoint(invertMatrix(t.transform), x, y);
    if (v < 0 || v > t.h) return false;
    const col = colBorderAt(t.data, u, COL_GRAB_PX / this.view.zoom);
    if (col === null) return false;
    this.colDrag = { id: t.id, col, x0: u, width: t.data.cols[col]!, preview: t };
    this.hidden.add(t.id);
    this.tiles.invalidate(t.bbox);
    this.selection.value = null;
    this.inkDirty = this.liveDirty = true;
    this.schedule();
    return true;
  }

  private colDragMove(s: Sample): void {
    const d = this.colDrag!;
    const t = this.itemById(d.id) as TableItem | null;
    if (!t) return;
    const [x, y] = screenToPage(this.view, s.x, s.y);
    const [u] = applyPoint(invertMatrix(t.transform), x, y);
    const data = resizeCol(t.data, d.col, d.width + u - d.x0);
    d.preview = { ...t, data, ...tableSize(data) };
    this.liveDirty = true;
    this.schedule();
  }

  private colDragEnd(): void {
    const d = this.colDrag!;
    this.colDrag = null;
    this.unhide();
    const t = this.itemById(d.id);
    if (!t || t.kind !== 'table') return;
    const ctx = this.layers.liveCtx;
    const data = fitRows(d.preview.data, tableMeasure(ctx, d.preview.data));
    if (data.cols[d.col] !== t.data.cols[d.col]) this.updateItem(t, { data, ...tableSize(data) });
    else this.refreshSelection();
  }

  private drawColDrag(): void {
    const { liveCtx, dpr } = this.layers;
    const z = this.view.zoom * dpr;
    liveCtx.setTransform(z, 0, 0, z, -this.view.x * z, -this.view.y * z);
    paintItem(liveCtx, this.colDrag!.preview, this.dark);
  }

  private drawPlacing(): void {
    const { liveCtx, dpr } = this.layers;
    const z = this.view.zoom * dpr;
    liveCtx.setTransform(z, 0, 0, z, -this.view.x * z, -this.view.y * z);
    paintItem(liveCtx, this.placedNow(), this.dark);
  }

  /** The ink tool in hand, or the one last used before switching to another tool. */
  private lastInkTool(): InkToolId {
    const prev = this.tools.previous();
    return this.inkTool() ?? ((INK_TOOLS as string[]).includes(prev) ? (prev as InkToolId) : 'ballpoint');
  }

  // ---- lasso and selection -------------------------------------------------

  private lassoStart(s: Sample): void {
    const [x, y] = screenToPage(this.view, s.x, s.y);
    this.lasso = { rect: this.tools.lasso.peek().mode === 'rect', path: [x, y] };
    this.liveDirty = true;
    this.schedule();
  }

  private lassoMove(samples: Sample[]): void {
    const l = this.lasso!;
    for (const s of samples) {
      const [x, y] = screenToPage(this.view, s.x, s.y);
      if (l.rect) l.path = [l.path[0]!, l.path[1]!, x, y];
      else l.path.push(x, y);
    }
    this.liveDirty = true;
    this.schedule();
  }

  private lassoEnd(): void {
    const l = this.lasso!;
    this.lasso = null;
    this.liveDirty = true;
    this.schedule();
    const xs = l.path.filter((_, i) => i % 2 === 0);
    const ys = l.path.filter((_, i) => i % 2 === 1);
    const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (extent * this.view.zoom < 8) {
      // a tap: offer Paste there when something has been copied
      if (this.clipboard.length) {
        this.pasteAt = [l.path[0]!, l.path[1]!];
        this.updateSelectionSignal();
      }
      return;
    }
    const polygon = l.rect ? rectPolygon(l.path[0]!, l.path[1]!, l.path[2]!, l.path[3]!) : l.path;
    const near: Element[] = [];
    for (const id of this.grid.query([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])) {
      const s = this.elements.get(id);
      if (s) near.push(s);
    }
    const ids = this.withGroups(selectByLasso(near, polygon));
    if (ids.length) this.setSelection(ids);
  }

  /** The ids plus every item grouped with any of them (a diagram selects whole). */
  private withGroups(ids: ID[]): ID[] {
    const groups = new Set<ID>();
    for (const id of ids) {
      const e = this.elements.get(id);
      if (e && isItem(e) && e.group) groups.add(e.group);
    }
    if (!groups.size) return ids;
    const out = new Set(ids);
    for (const e of this.elements.values()) if (isItem(e) && e.group && groups.has(e.group)) out.add(e.id);
    return [...out];
  }

  private selected(): Element[] {
    const out: Element[] = [];
    for (const id of this.sel?.ids ?? []) {
      const s = this.elements.get(id);
      if (s) out.push(s);
    }
    return out;
  }

  private setSelection(ids: ID[]): void {
    this.pasteAt = null;
    this.sel = { ids, bbox: [0, 0, 0, 0] };
    this.refreshSelection();
  }

  /** Re-derive the box from strokes that still exist (undo can remove or move them). */
  private refreshSelection(): void {
    if (!this.sel) return;
    const strokes = this.selected();
    if (!strokes.length) return this.clearSelection();
    this.sel = { ids: strokes.map((s) => s.id), bbox: selectionBBox(strokes) };
    this.updateSelectionSignal();
    this.liveDirty = true;
    this.schedule();
  }

  clearSelection(): void {
    if (!this.sel && !this.pasteAt && !this.selection.peek()) return;
    this.sel = null;
    this.pasteAt = null;
    this.selection.value = null;
    this.liveDirty = true;
    this.schedule();
  }

  private updateSelectionSignal(): void {
    const r = this.stage.getBoundingClientRect();
    if (this.sel && !this.selDrag) {
      const [x0, y0] = pageToScreen(this.view, this.sel.bbox[0], this.sel.bbox[1]);
      const [x1, y1] = pageToScreen(this.view, this.sel.bbox[2], this.sel.bbox[3]);
      this.selection.value = {
        x: r.left + x0,
        y: r.top + y0,
        w: x1 - x0,
        h: y1 - y0,
        count: this.sel.ids.length,
      };
    } else if (this.pasteAt) {
      const [x, y] = pageToScreen(this.view, ...this.pasteAt);
      this.selection.value = { x: r.left + x, y: r.top + y, w: 0, h: 0, count: 0 };
    } else this.selection.value = null;
  }

  private selDragStart(handle: Handle, s: Sample): void {
    this.selDrag = { handle, start: screenToPage(this.view, s.x, s.y), matrix: IDENTITY };
    for (const st of this.selected()) {
      this.hidden.add(st.id);
      this.tiles.invalidate(st.bbox);
    }
    this.selection.value = null; // the action bar hides while dragging
    this.inkDirty = this.liveDirty = true;
    this.schedule();
  }

  private selDragMove(s: Sample): void {
    const d = this.selDrag!;
    d.matrix = dragMatrix(d.handle, this.sel!.bbox, d.start, screenToPage(this.view, s.x, s.y));
    this.liveDirty = true;
    this.schedule();
  }

  private selDragEnd(): void {
    const { matrix } = this.selDrag!;
    this.selDrag = null;
    this.unhide();
    if (!isIdentity(matrix)) this.commit({ type: 'transform', ids: [...this.sel!.ids], matrix });
    else this.updateSelectionSignal();
  }

  private unhide(): void {
    for (const id of this.hidden) {
      const s = this.elements.get(id);
      if (s) this.tiles.invalidate(s.bbox);
    }
    this.hidden.clear();
    this.inkDirty = this.liveDirty = true;
    this.schedule();
  }

  /** Copies of elements moved by m, with new ids, stacked on top of everything. */
  private copies(elements: Element[], m: Matrix): Element[] {
    // a copied stamp stays one group, apart from the original
    const groups = new Map<ID, ID>();
    return [...elements]
      .sort((a, b) => a.z - b.z)
      .map((s) => {
        const c = applyMatrix({ ...s, id: ulid(), z: ++this.maxZ, createdAt: Date.now() }, m);
        if (isItem(c) && c.group) {
          if (!groups.has(c.group)) groups.set(c.group, ulid());
          c.group = groups.get(c.group);
        }
        if (!isItem(c)) c.bbox = inkBBox(c);
        return c;
      });
  }

  deleteSelection(): void {
    const strokes = this.selected();
    this.clearSelection();
    if (strokes.length) this.commit({ type: 'remove', strokes });
  }

  duplicateSelection(): void {
    const off = 20 / this.view.zoom;
    const dup = this.copies(this.selected(), translate(off, off));
    if (!dup.length) return;
    this.commit({ type: 'add', strokes: dup });
    this.setSelection(dup.map((s) => s.id));
  }

  copySelection(): void {
    this.clipboard = this.selected();
    this.canPaste.value = this.clipboard.length > 0;
  }

  /** Paste the copied strokes centred where the lasso tapped, or in the middle of the screen. */
  paste(): void {
    if (!this.clipboard.length) return;
    const b = selectionBBox(this.clipboard);
    const { w, h } = this.layers.size;
    const [tx, ty] = this.pasteAt ?? screenToPage(this.view, w / 2, h / 2);
    const pasted = this.copies(this.clipboard, translate(tx - (b[0] + b[2]) / 2, ty - (b[1] + b[3]) / 2));
    this.commit({ type: 'add', strokes: pasted });
    this.setSelection(pasted.map((s) => s.id));
  }

  /** Bring the selection above (front) or below (back) everything else, keeping its own order. */
  restack(front: boolean): void {
    const strokes = this.selected().sort((a, b) => a.z - b.z);
    if (!strokes.length) return;
    let minZ = Infinity;
    for (const s of this.elements.values()) minZ = Math.min(minZ, s.z);
    const base = front ? this.maxZ + 1 : minZ - strokes.length;
    this.commit({
      type: 'style',
      ids: strokes.map((s) => s.id),
      before: strokes.map((s) => ({ z: s.z })),
      after: strokes.map((_, i) => ({ z: base + i })),
    });
  }

  /** The selected strokes' colour when they all share one, else null. */
  selectionColor(): string | null {
    const colors = new Set(this.selected().map(colorOf));
    return colors.size === 1 ? [...colors][0]! : null;
  }

  /** Recolour the selected strokes as one undo step. Returns false when nothing is selected. */
  restyleSelection(patch: { color: string }): boolean {
    const els = this.selected().filter((s) => colorOf(s) !== patch.color);
    if (!this.sel) return false;
    if (els.length)
      this.commit({
        type: 'style',
        ids: els.map((s) => s.id),
        before: els.map((s) => (isItem(s) ? { data: s.data } : { color: s.color })),
        after: els.map((s) =>
          isItem(s) ? { data: { ...s.data, color: patch.color } } : { color: patch.color },
        ),
      });
    return true;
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
    const near: Element[] = [];
    for (const id of this.grid.query([x0 - r, y0 - r, x1 + r, y1 + r])) {
      const s = this.elements.get(id);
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
      if (!isItem(s)) s.bbox = inkBBox(s); // fragments come with point bounds; use the drawn ink's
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

  private addToMemory(s: Element): void {
    this.elements.set(s.id, s);
    this.grid.insert(s.id, s.bbox);
    if (s.z > this.maxZ) this.maxZ = s.z;
  }

  private removeFromMemory(s: Element): void {
    this.elements.delete(s.id);
    this.grid.remove(s.id);
    dropOutline(s.id);
  }

  /** Do a new undoable command: record it, then apply and save it. */
  commit(cmd: Command): void {
    this.history.push(cmd);
    this.applyCommand(cmd);
  }

  /** Apply a command (new, undone or redone) to memory and tiles, and save it. */
  private applyCommand(cmd: Command): void {
    const puts: Element[] = [];
    if (cmd.type === 'transform' || cmd.type === 'style') {
      cmd.ids.forEach((id, i) => {
        const s = this.elements.get(id);
        if (!s) return;
        if (isItem(s)) return this.applyToItem(s, cmd, i, puts);
        const next =
          cmd.type === 'transform' ? applyMatrix(s, cmd.matrix) : { ...s, ...(cmd.after[i] ?? {}) };
        // A move or a colour/order change keeps the shape: reuse the outline instead of
        // re-running perfect-freehand for every stroke (thousands in a big selection).
        const [a, b, c, d, e, f] = cmd.type === 'transform' ? cmd.matrix : [1, 0, 0, 1, 0, 0];
        const sameShape =
          a === 1 && b === 0 && c === 0 && d === 1 && (cmd.type === 'transform' || next.size === s.size);
        const kept = sameShape ? translateOutline(cachedOutline(s), e, f) : null;
        this.removeFromMemory(s);
        this.tiles.invalidate(s.bbox);
        if (kept) {
          seedOutline(next.id, kept);
          next.bbox = [s.bbox[0] + e, s.bbox[1] + f, s.bbox[2] + e, s.bbox[3] + f];
        } else next.bbox = inkBBox(next);
        this.addToMemory(next);
        this.tiles.invalidate(next.bbox);
        puts.push(next);
      });
    } else {
      const removed = cmd.type === 'add' ? [] : cmd.type === 'remove' ? cmd.strokes : cmd.removed;
      const added = cmd.type === 'add' ? cmd.strokes : cmd.type === 'replace' ? cmd.added : [];
      for (const s of removed) {
        this.removeFromMemory(s);
        this.tiles.invalidate(s.bbox);
      }
      for (const s of added) {
        this.addToMemory(s);
        this.tiles.invalidate(s.bbox);
      }
    }
    this.repo.apply(this.pageId, cmd, this.history.persistable(), puts);
    this.syncUndoState();
    this.inkDirty = true;
    this.schedule();
    if (this.sel) this.refreshSelection();
  }

  /** A move or restyle of one item: the matrix composes onto its own, the patch replaces fields. */
  private applyToItem(
    s: Item,
    cmd: Command & { type: 'transform' | 'style' },
    i: number,
    puts: Element[],
  ): void {
    const next: Item =
      cmd.type === 'transform' ? applyMatrix(s, cmd.matrix) : ({ ...s, ...(cmd.after[i] ?? {}) } as Item);
    next.bbox = itemBBox(next);
    this.removeFromMemory(s);
    this.tiles.invalidate(s.bbox);
    this.addToMemory(next);
    this.tiles.invalidate(next.bbox);
    puts.push(next);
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
      case 'two':
        return this.moveRuler(g);
      case 'pan':
        if (this.rulerGrab) return;
        return this.setView(panBy(this.view, g.dx, g.dy));
      case 'tap':
        return this.tapAt(g.x, g.y);
      case 'pinch': {
        if (this.rulerGrab) return;
        const r = this.layers.live.getBoundingClientRect();
        return this.setView(zoomAt(this.view, g.cx - r.left, g.cy - r.top, g.factor));
      }
    }
  }

  /** Fit all ink on screen (or reset to 100% at the origin on an empty page). */
  fit(): void {
    const { w, h } = this.layers.size;
    if (this.elements.size === 0 || !w || !h) return this.setView({ x: 0, y: 0, zoom: 1 });
    const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of this.elements.values()) {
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
    this.viewVersion.value++;
    if (this.live || this.sel || this.lasso || this.ruler.peek()) this.liveDirty = true;
    if (this.sel || this.pasteAt) this.updateSelectionSignal();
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
        const list: Element[] = [];
        for (const id of ids) {
          const s = this.elements.get(id);
          if (s && !this.hidden.has(id)) list.push(s);
        }
        paintElements(ctx, list, this.dark);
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

  private cssVars = new Map<string, string>();

  /** A theme colour from CSS, read once per theme rather than on every frame. */
  private cssVar(name: string): string {
    let v = this.cssVars.get(name);
    if (v === undefined) {
      v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      this.cssVars.set(name, v);
    }
    return v;
  }

  private onSchemeChange = (): void => {
    this.cssVars.clear();
    this.paperDirty = true;
    // default ink changes shade with the theme
    this.tiles.invalidateAll();
    this.inkDirty = true;
    this.schedule();
  };

  /** The page's paper: plain, dotted, ruled or grid, tiled across the endless board. */
  private renderPaper(): void {
    this.paperDirty = false;
    const { bgCtx, bg, dpr, size } = this.layers;
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    bgCtx.clearRect(0, 0, bg.width, bg.height);
    const m = paperMarks(this.paper.peek().template, this.view, size.w, size.h);
    const color = this.cssVar('--paper-dot');
    if (m.dots.length) {
      const r = Math.min(1.5, Math.max(0.9, this.view.zoom * 1.1)) * dpr;
      bgCtx.fillStyle = color;
      bgCtx.beginPath();
      for (const [x, y] of m.dots) {
        bgCtx.moveTo(x * dpr + r, y * dpr);
        bgCtx.arc(x * dpr, y * dpr, r, 0, Math.PI * 2);
      }
      bgCtx.fill();
    }
    if (m.hLines.length || m.vLines.length) {
      // one device pixel, centred on the pixel grid so rules stay crisp
      bgCtx.strokeStyle = color;
      bgCtx.lineWidth = 1;
      bgCtx.beginPath();
      for (const y of m.hLines) {
        const py = Math.round(y * dpr) + 0.5;
        bgCtx.moveTo(0, py);
        bgCtx.lineTo(bg.width, py);
      }
      for (const x of m.vLines) {
        const px = Math.round(x * dpr) + 0.5;
        bgCtx.moveTo(px, 0);
        bgCtx.lineTo(px, bg.height);
      }
      bgCtx.stroke();
    }
  }

  /** Change the page's paper; saved at once, not an undo step (it isn't ink). */
  setPaper(paper: PaperSpec): void {
    this.paper.value = paper;
    void this.repo.setPaper(this.pageId, paper);
    this.paperDirty = true;
    this.schedule();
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
    const { liveCtx } = this.layers;
    liveCtx.setTransform(1, 0, 0, 1, 0, 0);
    liveCtx.clearRect(0, 0, this.layers.live.width, this.layers.live.height);
    this.drawLaser();
    if (this.ruler.peek()) this.drawRuler();
    if (this.erase) this.drawEraserCircle(this.erase.sx, this.erase.sy);
    else if (this.lasso) this.drawLasso(this.lasso);
    else if (this.placeDrag) this.drawPlacing();
    else if (this.colDrag) this.drawColDrag();
    else if (this.sel) this.drawSelection();
    else if (this.live) this.drawLiveStroke(this.live);
    else if (this.hoverAt) this.drawHover(this.hoverAt);
  }

  private drawLiveStroke(l: LiveStroke): void {
    if (l.points.length === 0) return;
    const { liveCtx, dpr } = this.layers;
    if (l.snap) {
      const z = this.view.zoom * dpr;
      liveCtx.setTransform(z, 0, 0, z, -this.view.x * z, -this.view.y * z);
      return paintItem(liveCtx, l.snap, this.dark);
    }
    const pts = l.points.slice();
    // one frame (~16 ms) of linear prediction, replaced by real samples on the next event
    const n = pts.length;
    if (n >= 8 && (l.vx || l.vy)) {
      const z = this.view.zoom;
      pts.push(pts[n - 4]! + (l.vx * 16) / z, pts[n - 3]! + (l.vy * 16) / z, pts[n - 2]!, pts[n - 1]! + 16);
    }
    if (l.tool === 'laser') return this.fillLaser(pts, 1);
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

  // ---- laser and hover ---------------------------------------------------

  /** Fading laser trails; keeps frames coming while any are visible. */
  private drawLaser(): void {
    const now = performance.now();
    if (this.live?.tool === 'laser') this.laser.hold(now);
    const trails = this.laser.strokesAt(now);
    for (const { points, alpha } of trails) this.fillLaser(points, alpha);
    if (trails.length) {
      this.liveDirty = true;
      this.schedule();
    }
  }

  /** A laser line: constant on-screen width, a soft glow, drawn in screen space. */
  private fillLaser(points: number[], alpha: number): void {
    const { liveCtx, dpr } = this.layers;
    const z = this.view.zoom;
    const screen = new Float32Array(points.length);
    for (let i = 0; i < points.length; i += 4) {
      screen[i] = (points[i]! - this.view.x) * z;
      screen[i + 1] = (points[i + 1]! - this.view.y) * z;
      screen[i + 2] = 0.5;
      screen[i + 3] = points[i + 3]!;
    }
    const temp = { tool: 'pen', pen: 'mono', size: LASER_WIDTH_PX, points: screen } as Stroke;
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.globalAlpha = alpha;
    liveCtx.shadowColor = LASER_COLOR;
    liveCtx.shadowBlur = 12 * dpr;
    liveCtx.fillStyle = LASER_COLOR;
    liveCtx.fill(outlineToPath(strokeOutline(temp)));
    liveCtx.shadowBlur = 0;
    liveCtx.globalAlpha = 1;
  }

  private onHover(s: Sample | null): void {
    this.hoverAt = s;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    // Safari doesn't always send pointerleave when the Pencil lifts away; hide after a quiet spell
    if (s) this.hoverTimer = setTimeout(() => this.onHover(null), HOVER_HIDE_MS);
    this.liveDirty = true;
    this.schedule();
  }

  /** Where the Pencil will land: the tool's footprint at the tip. */
  private drawHover(s: Sample): void {
    const { liveCtx, dpr } = this.layers;
    const t = this.tools.tool.peek();
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (t === 'eraser') return this.drawEraserCircle(s.x, s.y);
    if (t === 'lasso') return;
    liveCtx.beginPath();
    if (t === 'laser') {
      liveCtx.fillStyle = LASER_COLOR;
      liveCtx.globalAlpha = 0.8;
      liveCtx.arc(s.x, s.y, LASER_WIDTH_PX / 2 + 1, 0, Math.PI * 2);
      liveCtx.fill();
      liveCtx.globalAlpha = 1;
      return;
    }
    const ink = this.tools.ink[t].peek();
    liveCtx.lineWidth = 1;
    liveCtx.strokeStyle = displayColor(ink.color, this.dark);
    liveCtx.globalAlpha = 0.7;
    liveCtx.arc(s.x, s.y, Math.max(2, (ink.size * this.view.zoom) / 2), 0, Math.PI * 2);
    liveCtx.stroke();
    liveCtx.globalAlpha = 1;
  }

  private accent(): string {
    return this.cssVar('--accent') || '#2f5bd3';
  }

  /** The lasso being drawn: a dashed accent line, closed back to its start. */
  private drawLasso(l: { rect: boolean; path: number[] }): void {
    const { liveCtx, dpr } = this.layers;
    const pts =
      l.rect && l.path.length === 4 ? rectPolygon(l.path[0]!, l.path[1]!, l.path[2]!, l.path[3]!) : l.path;
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.setLineDash([5, 5]);
    liveCtx.lineWidth = 1.5;
    liveCtx.strokeStyle = this.accent();
    liveCtx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      const [sx, sy] = pageToScreen(this.view, pts[i]!, pts[i + 1]!);
      if (i === 0) liveCtx.moveTo(sx, sy);
      else liveCtx.lineTo(sx, sy);
    }
    if (l.rect) liveCtx.closePath();
    liveCtx.stroke();
    liveCtx.setLineDash([]);
  }

  /** Dragged strokes (with the live matrix), then the dashed box, corner handles and rotate knob. */
  private drawSelection(): void {
    const sel = this.sel!;
    const m = this.selDrag?.matrix ?? IDENTITY;
    const { liveCtx, dpr } = this.layers;
    if (this.selDrag) {
      const z = this.view.zoom * dpr;
      const v: Matrix = [z, 0, 0, z, -this.view.x * z, -this.view.y * z];
      liveCtx.setTransform(...compose(v, m));
      paintElements(liveCtx, this.selected(), this.dark);
    }
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const accent = this.accent();
    const screen = (x: number, y: number) => pageToScreen(this.view, ...applyPoint(m, x, y));
    const c = corners(sel.bbox);
    const box = [c.nw, c.ne, c.se, c.sw].map(([x, y]) => screen(x, y));
    liveCtx.setLineDash([4, 4]);
    liveCtx.lineWidth = 1;
    liveCtx.strokeStyle = accent;
    liveCtx.beginPath();
    box.forEach(([x, y], i) => (i ? liveCtx.lineTo(x, y) : liveCtx.moveTo(x, y)));
    liveCtx.closePath();
    liveCtx.stroke();
    liveCtx.setLineDash([]);
    const [kx, ky] = rotateKnob(sel.bbox, m, this.view);
    const [tx, ty] = screen((sel.bbox[0] + sel.bbox[2]) / 2, sel.bbox[1]);
    liveCtx.beginPath();
    liveCtx.moveTo(tx, ty);
    liveCtx.lineTo(kx, ky);
    liveCtx.stroke();
    liveCtx.fillStyle = this.cssVar('--paper') || '#fff';
    for (const [x, y] of [...box, [kx, ky] as [number, number]]) {
      liveCtx.beginPath();
      liveCtx.arc(x, y, 5, 0, Math.PI * 2);
      liveCtx.fill();
      liveCtx.stroke();
    }
  }

  /** Hairline circle the size of the eraser, centred on the tip (screen px). */
  private drawEraserCircle(sx: number, sy: number): void {
    const { liveCtx, dpr } = this.layers;
    const r = this.tools.eraser.peek().size / 2;
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.lineWidth = 1;
    liveCtx.strokeStyle = this.cssVar('--text-2') || '#5e554a';
    liveCtx.beginPath();
    liveCtx.arc(sx, sy, r, 0, Math.PI * 2);
    liveCtx.stroke();
  }

  // ---- e2e -----------------------------------------------------------------

  private inkOnly(): Stroke[] {
    return [...this.elements.values()].filter((e): e is Stroke => !isItem(e));
  }

  private exposeTestHook(): void {
    (window as unknown as { __inkpad: unknown }).__inkpad = {
      strokeCount: () => this.inkOnly().length,
      strokes: () =>
        this.inkOnly().map((s) => ({
          id: s.id,
          tool: s.tool,
          pen: s.pen,
          color: s.color,
          size: s.size,
          opacity: s.opacity,
          z: s.z,
          points: Array.from(s.points),
        })),
      outline: (id: ID) => {
        const s = this.elements.get(id);
        return s && !isItem(s) ? cachedOutline(s) : null;
      },
      items: () => [...this.elements.values()].filter(isItem),
      ruler: () => this.ruler.peek(),
      /** Place an item as one undoable step (its bbox and z are filled in). */
      addItem: (item: Item) => {
        const it = { ...item, pageId: this.pageId, z: ++this.maxZ };
        it.bbox = itemBBox(it);
        this.commit({ type: 'add', strokes: [it] });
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
      selectionCount: () => this.sel?.ids.length ?? 0,
      setLasso: (mode: 'free' | 'rect') => (this.tools.lasso.value = { mode }),
      setLaserDelay: (delayMs: number) => (this.tools.laser.value = { delayMs }),
      /** Render pending layers now instead of on the next frame (headless frames can be slow). */
      renderNow: () => {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.frame();
      },
      setInk: (t: InkToolId, patch: Parameters<ToolState['setInk']>[1]) => this.tools.setInk(t, patch),
    };
  }
}

/** The colour an element is drawn in: ink colour, or the item's own. */
function colorOf(e: Element): string {
  return isItem(e) ? e.data.color : e.color;
}
