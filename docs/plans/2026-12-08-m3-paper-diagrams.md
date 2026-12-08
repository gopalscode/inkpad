# M3: Paper and Diagrams Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** v0.3: paper styles on the board, vector items (shapes, text, tables, one-tap diagrams), shape snap and a ruler, all undoable, saved, selectable and erasable like ink.

**Architecture:** A new `Item` element lives beside `Stroke` in the same page. Both are `Element`s: one spatial grid, one z order, one command history, one tile painter. Items are drawn in local coordinates inside a `w × h` box and placed by an affine `transform`, so lasso move, scale and rotate reuse the M2 matrix code. Text is painted on canvas and edited through one overlay `<textarea>`. Stamps expand into a group of ordinary items.

**Tech Stack:** Vite, TypeScript, Canvas 2D, idb, Vitest (happy-dom), Playwright (webkit-ipad, chromium). No new dependencies.

**Spec:** docs/SPEC.md (binding, especially §8 and §9), docs/BRIEF.md §2.4–2.6, §2.8.

## Global Constraints

- Every committed change is one undoable command, saved in the pen-up transaction (SPEC §5 autosave contract, §8.2).
- Items use the same commands as strokes and are persisted the same way (SPEC §8.5). Persisted undo stays capped at 200 entries and 2 MB.
- Text edits commit on 500 ms of typing inactivity, on blur and on `pagehide`. Item transforms commit on handle release (SPEC §8.7).
- No `innerHTML` with user text. Text goes to canvas `fillText` or `textContent` only.
- Runtime styles via CSSOM only (CSP, SPEC §8.11). No network requests.
- Paper styles tile across the infinite page (SPEC §8.4). Paged mode stays M4.
- Design direction: quiet chrome, one accent, 4 px grid, sentence case, no emoji (BRIEF §2.15, the unslop pass).
- Conventional Commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Run `npm run lint` (eslint + prettier), not bare eslint.
- Headless Linux WebKit renders a frame every ~325 ms: e2e tests dispatch input atomically in one `page.evaluate` and render through the test hook's `renderNow()`.

## Review Focus

1. Undo and redo across a reload with items in the history: an item added, moved, recoloured and deleted must replay into the same state after reopening the app.
2. A table or text box typed into and the app put away within 500 ms: the text must survive (pagehide flush).
3. A rotated, scaled item hit by the whole-stroke eraser or lasso: hit testing uses the transformed shape, not the unrotated box.
4. Very long text in a text box or cell (5,000 characters, a long word with no spaces): wraps or breaks, no runaway width, no crash.
5. Stamp parameters at their limits (array N = 1 and 64, matrix 12 × 12, tree depth 4): sensible layout, nothing off the item's box.

Each line has its test in the task that owns it (Tasks 2, 5, 3, 5, 7).

---

### Task 1: Paper styles on the board

**Files:** Modify `src/storage/db.ts` (`PaperSpec`), `src/storage/repo.ts` (`setPaper`), `src/editor/editor.ts` (`renderPaper`, `setPaper`), `src/main.ts`. Create `src/canvas/paper.ts`, `src/ui/paperMenu.ts`. Test `tests/unit/paper.test.ts`, `tests/e2e/paper.spec.ts`.

**Interfaces:**
- Produces: `type PaperTemplate = 'plain' | 'dotted' | 'ruled' | 'grid'`; `PaperSpec = { template: PaperTemplate; color: 'theme' }` (stored `'blank'` reads as `'dotted'`, the v0.1 look); `paperMarks(t: PaperTemplate, view: {x;y;zoom}, w: number, h: number): { dots: [number, number][]; hLines: number[]; vLines: number[]; step: number }` in screen px; `repo.setPaper(pageId, paper)`; `editor.paper: Signal<PaperSpec>`.
- Values: dotted step 24 page units (doubling while `step·zoom < 12`); ruled 32 units, horizontal lines only; grid 24 units, both directions. Plain draws nothing.

- [ ] Test `paperMarks`: plain is empty; ruled gives `hLines` only with spacing `32·zoom`; grid gives both; at zoom 0.25 the step doubles until ≥ 12 px; old `'blank'` maps to dotted (`normalizePaper({template:'blank'})`).
- [ ] Run, watch fail. Implement `paper.ts`, switch `renderPaper` to it (lines 1 device px, `--paper-dot` colour).
- [ ] Paper button (lucide `Notebook`-style icon) in the toolbar's right group opens a popover with four labelled previews (segmented, role radio). Choice saves at once through `repo.setPaper` and re-renders.
- [ ] E2E: choose Ruled, reload, Ruled is still selected and a background pixel on a rule line is non-transparent while one between rules is transparent.
- [ ] Commit `feat: plain, dotted, ruled and grid paper`.

### Task 2: Items in the model, history, storage and painter

**Files:** Modify `src/model/types.ts`, `src/model/history.ts`, `src/storage/repo.ts`, `src/storage/db.ts`, `src/ink/paint.ts`, `src/editor/editor.ts`, `src/main.ts`, `src/tools/transform.ts`. Create `src/items/types.ts`, `src/items/geometry.ts`. Tests `tests/unit/items.test.ts`, `tests/unit/history.test.ts`, `tests/unit/repo.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces (in `src/items/types.ts`):
  - `ItemBase { id; pageId; kind: 'shape' | 'text' | 'table'; w: number; h: number; transform: Matrix; bbox: BBox; z: number; group?: ID; createdAt: number }`.
  - `ShapeData { shape: ShapeKind; color: string; width: number; fill: 'none' | 'solid' | 'tint'; points?: number[] }` with `ShapeKind = 'line' | 'arrow' | 'double-arrow' | 'rect' | 'rounded-rect' | 'ellipse' | 'triangle' | 'diamond' | 'polygon'`. `points` are local polygon vertices for `'polygon'`.
  - `TextData { text: string; font: 'sans' | 'serif' | 'mono'; size: number; color: string; bold: boolean; italic: boolean; code: boolean }`.
  - `TableData { cols: number[]; rows: number[]; cells: string[][]; color: string; size: number }`.
  - `Item = ShapeItem | TextItem | TableItem` (`kind` + `data`); `Element = Stroke | Item`; `isItem(e): e is Item` (`'kind' in e`).
- Produces (in `src/items/geometry.ts`): `itemBBox(item): BBox` (transformed box corners, padded by half the line width); `itemCorners(item): [number, number][]`; `itemHit(item, x, y, r): boolean` (point within `r` of the transformed shape; a filled shape or text/table counts its inside).
- Commands keep their v0.2 field names for persisted-history compatibility. `add/remove/replace` hold `Element[]` in `strokes`/`removed`/`added`; `transform` and `style` take ids of either. `StylePatch` gains `data?: unknown` (an item's whole data, for text and table edits), and `color` on an item means its shape, text or line colour. `applyMatrix(item, m)` composes `m` onto `item.transform`.
- `repo.apply` writes items to the `items` store and strokes to `strokes`, in the same transaction. `repo.loadPage(pageId)` returns `{ strokes, items, history }`.
- `paintElements(ctx, elements, dark)` replaces `paintStrokes`: highlighters first, then everything else by z. Items paint through `paintItem(ctx, item, dark)` (shape paths in Task 3, text and tables in Task 5).

- [ ] Unit: `itemBBox` of a 100 × 50 item rotated 90° about its centre is 50 × 100. `itemHit` on a rotated rect edge is true, and false at the unrotated box corner outside it (Review Focus 3). History inverts `add` of an item, `transform` of an item, `style` colour of an item.
- [ ] Unit (repo, fake-indexeddb): apply `add` with one stroke and one item, then load: both come back, each in its own store. Undo record persisted; reopen and undo removes the item (Review Focus 1).
- [ ] Implement. The editor's `strokes` map becomes `elements: Map<ID, Element>`; the grid, `selected()`, `copies()`, lasso (an item counts as inside when ≥ 3 of its 4 corners plus centre are inside), the whole-stroke eraser (`itemHit`) and the partial eraser (removes a touched item whole) all accept items. Test hook gains `items()` and `addItem(item)`.
- [ ] E2E: `addItem` a rect shape through the hook, lasso and drag it, reload, it is at the new place; undo puts it back.
- [ ] Commit `feat: vector items beside ink in one model`.

### Task 3: Shapes and the shape tool

**Files:** Create `src/items/shapes.ts`, `src/ui/insertMenu.ts`. Modify `src/editor/editor.ts`, `src/ui/toolbar.ts`, `src/tools/state.ts`, `src/styles/toolbar.css`. Tests `tests/unit/shapes.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces: `shapePath(d: ShapeData, w: number, h: number): Path2D` in local units; `arrowHead(x0, y0, x1, y1, width): number[]` (triangle, length `max(10, width·4)`). `ToolState.shape: Signal<{ kind: ShapeKind; fill: ShapeData['fill'] }>` persisted with the other tools. A transient editor mode `place: { kind: 'shape' | 'text' | 'table' | 'stamp'; … } | null` (not persisted).
- Insert button (lucide `Plus`) after the colour circle opens a menu: Text, Shape ▸ (the nine kinds plus Fill none/solid/tint), Table, Diagrams, Ruler. Choosing Shape enters shape placement: pen or finger drag draws the shape from the press point to the current point (Shift-like constraint not needed); lift commits one `add`. The shape takes the current ink tool's colour and `max(2, size)` width. Tap without a drag places a 120 × 80 default.
- Lines and arrows are stored with their box spanning the two ends; `ShapeData.points` holds `[x0, y0, x1, y1]` local ends so direction survives.

- [ ] Unit: `shapePath` for each kind does not throw and its bounds (via a recording mock context) stay within `[−width, w + width] × [−width, h + width]`; `arrowHead` points along the line.
- [ ] Implement shapes, insert menu, placement mode. Tint fill = colour at 20 % alpha.
- [ ] E2E: Insert ▸ Shape ▸ Ellipse, drag 100,100 → 300,200 with the pen: one item of kind shape, `w ≈ 200`, `h ≈ 100`; undo removes it; Fill solid paints the centre pixel.
- [ ] Commit `feat: shape tool with nine shapes and fills`.

### Task 4: Shape snap on hold

**Files:** Create `src/ink/recognize.ts`. Modify `src/editor/editor.ts`. Tests `tests/unit/recognize.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces: `recognize(points: ArrayLike<number>): { kind: ShapeKind; box: BBox; rotation: number; points?: number[] } | null` per SPEC §5: resample to 64; score line (total least squares residual / length < 0.04), ellipse (closed, algebraic fit residual < 0.12), polygon (closed, Douglas–Peucker 3–6 corners with tolerance 6 % of the diagonal; 4 corners near right angles → rect, 4 corners on the box mid-sides → diamond, 3 → triangle); arrow = an open line plus a short V at its end. Scribble guard: path length / bbox diagonal > 6 → null.
- Pens (not the highlighter) arm a 500 ms `HoldDetector({ anywhere: true })` once `drawnFar` (12 px). When it fires and `recognize` returns a shape, the live stroke is replaced live by the shape preview; lift commits one `add` of a shape item (colour and width from the pen) instead of the stroke. Null → the stroke stays as drawn.

- [ ] Unit with synthetic strokes (with ±3 % jitter from a seeded random): line, circle, ellipse 2:1, rectangle, rotated rectangle 30°, triangle, diamond, arrow each recognised as their kind; a scribble, a spiral and a handwritten-looking "e" return null.
- [ ] Implement. E2E: draw a rough circle with the pen, hold 600 ms, lift: one shape item `ellipse`, zero strokes.
- [ ] Commit `feat: hold to snap a drawing into a clean shape`.

### Task 5: Text boxes and tables

**Files:** Create `src/items/text.ts`, `src/items/table.ts`, `src/ui/textEditor.ts`. Modify `src/editor/editor.ts`, `src/input/gestures.ts`, `src/input/router.ts`, `src/ui/selectionBar.ts`, `src/ui/insertMenu.ts`, `src/main.ts`. Tests `tests/unit/text.test.ts`, `tests/unit/table.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces: `layoutText(text, maxW, measure: (s) => number): string[]` (word wrap; a word wider than `maxW` breaks by character; explicit newlines kept); `paintText(ctx, item, dark)`; `tableCellAt(t: TableData, x, y): [row, col] | null`; `addRow(t, at)`, `addCol(t, at)`, `resizeCol(t, i, w)` (min 24), all pure and returning new data; `paintTable(ctx, item, dark)`.
- Fonts: system stacks, `sans` = the UI's Inter, `serif` = `ui-serif, 'New York', Georgia, serif`, `mono` = `ui-monospace, 'SF Mono', Menlo, monospace`. Code style = mono on a tinted rounded background. (Ruling: no self-hosted serif and mono files until PDF export needs them in M5.)
- One-finger tap: the gesture recogniser emits `{ type: 'tap', x, y }` for a single short touch (≤ 250 ms, ≤ 10 px), still honouring the palm guard. A tap on a text item or table cell opens `textEditor`: a `<textarea>` positioned over the box (transformed by CSS matrix), same font and size. Edits commit a `style` command whose patch carries the item's whole `data` (`StylePatch.data?: unknown`, before/after per id) after 500 ms idle, on blur and on `pagehide` (Review Focus 2). Insert ▸ Text places a box where the next tap lands and opens the editor. Tables: Insert ▸ Table asks rows × cols (default 3 × 3, max 20 × 12); dragging a column border (±8 px) resizes; + buttons at the right and bottom edges of a selected table add a column or row.

- [ ] Unit: `layoutText` wraps at word boundaries, breaks a 200-character word, keeps blank lines, and lays out 5,000 characters in under 20 ms (Review Focus 4). Table helpers keep `cells` rectangular; `tableCellAt` at borders and outside.
- [ ] Implement. Selection bar gains Edit when exactly one text or table item is selected.
- [ ] E2E: insert text, type "Two pointers", blur: the item's text is that; reload: still there. Insert a 2 × 2 table, tap cell (1,1), type "mid", put the app away (pagehide) within 200 ms, reload: the cell holds "mid".
- [ ] Commit `feat: text boxes and tables you can type into`.

### Task 6: Ruler

**Files:** Create `src/tools/ruler.ts`, `src/ui/ruler.ts`. Modify `src/editor/editor.ts`, `src/input/gestures.ts`. Tests `tests/unit/ruler.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces: `class Ruler { x; y; angle; length = 600 }` (page units); `snapToRuler(r: Ruler, px, py, within: number): [number, number] | null` (project onto the nearer long edge when within `within` page units); `rulerFromTwoFingers(prev: [[x,y],[x,y]], next: [[x,y],[x,y]], r): Ruler` (translate by the midpoint change, rotate by the angle change).
- Insert ▸ Ruler toggles it. Two fingers on the ruler move and rotate it (instead of pan/zoom). A pen stroke that starts within 16 screen px of an edge is projected onto that edge for its whole length. The ruler shows its angle in whole degrees while turning, snapping to 0/45/90 within 2°.
- [ ] Unit: snap projection, rotation from two-finger frames, angle snap.
- [ ] E2E: show ruler, draw a wobbly line along its edge: all stroke points lie on the edge within 0.5 units.
- [ ] Commit `feat: ruler that straightens strokes along its edge`.

### Task 7: One-tap diagrams (stamps)

**Files:** Create `src/stamps/library.ts`, `src/stamps/build.ts`, `src/ui/stampPicker.ts`. Modify `src/ui/insertMenu.ts`, `src/editor/editor.ts`. Tests `tests/unit/stamps.test.ts`, `tests/e2e/items.spec.ts`.

**Interfaces:**
- Produces: `StampDef { id; name; group: 'Basic' | 'DSA' | 'Flowchart' | 'Other'; params: { key; label; min; max; default }[]; build(p: Record<string, number>, style: { color; width }): Item[] }` with items at local page offsets from (0,0); `placeStamp(def, params, x, y, style): Item[]` (fresh ids, one shared `group`, positioned at the tap); recents (8) persisted in settings key `'stamps'`.
- Library (BRIEF §2.5): Basic (box, rounded box, circle, diamond, triangle, line, arrow, double arrow); DSA (array N 1–64 with indices, matrix rows × cols ≤ 12, singly and doubly linked list node, linked list of N ≤ 12, stack N, queue N, binary tree node, complete binary tree depth 2–4, graph node, hash table K ≤ 16 buckets, call-stack frame, pointer arrow labelled i / j / low / high / mid); Flowchart (start/end, process, decision, input/output); Other (Venn 2 and 3, number line, coordinate axes). Labels are text items. Grouped items select and move together (lasso of any member selects the group).
- [ ] Unit: every stamp builds at default, min and max params without throwing, every item lies inside the stamp's reported box and the array of 64 has 64 cells and 64 labels (Review Focus 5).
- [ ] Implement picker: a grid of drawn previews by group, recents on top, a small parameter row for stamps that have params, then tap the page to place.
- [ ] E2E: Diagrams ▸ Array, N = 5, tap the page: 5 cell shapes and 5 label texts in one group; one undo removes all of them.
- [ ] Commit `feat: one-tap DSA, flowchart and basic diagrams`.

### Task 8: Release v0.3.0

- [ ] Full lint, unit and e2e green; `/unslop` pass over the insert menu, popovers, stamp picker, text editor and paper menu in both themes.
- [ ] Whole-branch review by a fresh reviewer; fix Critical and Important findings test-first; ledger minors.
- [ ] README: lead with a screen recording and light and dark screenshots of real notes (a DSA dry run with an array stamp, a table and ruled paper), what Inkpad does and does not do, install steps (BRIEF §12), privacy, architecture in five lines.
- [ ] CHANGELOG v0.3.0, version 0.3.0, merge `feat/m3-paper-diagrams` into main, tag `v0.3.0`, confirm CI deploy and the live build.
