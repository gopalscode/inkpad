# Inkpad: Build Brief for Claude Code

> **How to use this file**
> 1. Make the project folder: `mkdir -p ~/Developer/inkpad/docs && cd ~/Developer/inkpad`
> 2. Save this file as `~/Developer/inkpad/docs/BRIEF.md`
> 3. Open Claude Code in `~/Developer/inkpad` and paste:
>    `Read docs/BRIEF.md fully. Follow Section 0 step by step. Ask me before creating the GitHub repo, before every push, and whenever this brief is unclear.`

---

## 0. Instructions for Claude Code (read first)

You are building **Inkpad**, a premium handwriting notes app for iPad that runs as an offline web app (PWA) installed to the Home Screen from Safari. It is hosted for free on GitHub Pages. The owner is **gopalscode** on GitHub. Quality bar: it should feel like GoodNotes or Notability, never like a generic AI-built app.

### 0.1 Workflow and skills, in this order

| Step | Run | What to do |
|---|---|---|
| 1 | `/superpowers:brainstorming` | Use this brief as the starting spec. Ask me only about what the brief leaves open. Save the final spec to `docs/SPEC.md`. |
| 2 | `/egm:egm-review docs/SPEC.md` | Fresh-eyes review of the spec. Fix the findings in the spec before planning. |
| 3 | `/superpowers:writing-plans` | Turn the spec into a plan, saved to `docs/plans/`. Follow the milestones in Section 11. |
| 4 | `/superpowers:executing-plans` | Build milestone by milestone. (Use `/superpowers:subagent-driven-development` only if I say so, because it costs more tokens.) |
| 5 | `/superpowers:test-driven-development` | Test first for storage, undo/redo, the eraser, shape detection, backup/restore, PDF export and the service worker update flow. |
| 6 | `/unslop` | Run after Milestone 4, and again before v1.0, on the library, the toolbar, settings and the Claude panel. |
| 7 | Playwright plugin | Run the end-to-end tests in Section 10 in WebKit with an iPad viewport after every milestone. |
| 8 | `/superpowers:systematic-debugging` | Whenever a test fails or a bug shows up. No fixes without finding the root cause first. |
| 9 | `/superpowers:verification-before-completion` | Before saying any milestone is done, show the test output and screenshots. |
| 10 | `/code-review` | Before each push to `main`. |

Runs automatically, no command needed:
- **context7**: look up the current docs for every library before using its API (Vite, vite-plugin-pwa, perfect-freehand, pdfjs-dist, pdf-lib, idb, Vitest, Playwright, the Anthropic Messages API). Do not rely on memory for API details.
- **security-guidance**: follow its warnings, especially about API key storage and rendering Claude's replies.

Do **not** use: `/feature-dev` (it overlaps with superpowers), `learning-output-style` (extra tokens), or the clangd, jdtls or pyright plugins (this is a TypeScript project).

### 0.2 Ground rules
- Ask me before: creating the GitHub repo, pushing, enabling GitHub Pages, adding any dependency not listed in Section 4, or dropping any feature in this brief.
- Never put secrets in the repo. The Claude API key lives only on the iPad.
- Commit small and often, following Section 9.
- After each milestone: give me the GitHub Pages link to test on the iPad, a short list of what changed, and screenshots in both light and dark mode.
- If a feature is impossible in iPad Safari, say so with the reason and propose the closest workable alternative. Don't fake it.

---

## 1. Product summary

**What:** an infinite-canvas and paged handwriting app with Apple Pencil pressure, notebooks, PDF annotation, one-tap shapes and DSA diagram stamps, images, audio synced to ink, and a built-in Claude assistant.
**For whom:** a CS student taking lecture notes, working through DSA problems (Striver A2Z), drawing dry runs, recursion trees and graphs, and annotating lecture PDFs.
**Why build it:** GoodNotes' free plan stops at 3 notebooks and Notability's free plan at 5 notes. Inkpad is free, unlimited and private.

**Hard constraints**
- Free forever. No backend, no accounts, no server costs.
- Works fully offline after the first load.
- All notes stay on the iPad (IndexedDB). Nothing is uploaded, except page images sent to Claude when the user explicitly asks for it.
- Target: iPadOS Safari as a Home Screen web app, and current versions of Safari, Chrome and Firefox on Mac for testing.
- It must never lose a stroke, even if Safari kills or reloads the app.

**Non-goals for v1** (say so in the app's About screen):
- iCloud sync between devices. Backup to Files covers moving notes instead.
- Apple Pencil double-tap and squeeze: Safari does not pass these to web apps.
- Offline handwriting recognition. Claude does handwriting-to-text when the user asks.
- Real-time collaboration.

---

## 2. Feature spec with acceptance criteria

Every feature below is required for v1.0 unless marked *(v1.1)*.

### 2.1 Ink engine
- **Pens:** ballpoint (even width), fountain (pressure and tilt shape the width), brush (strong pressure taper), and monoline (exact width, for diagrams).
  - Pressure from `PointerEvent.pressure`, tilt from `altitudeAngle`/`azimuthAngle` (fall back to `tiltX`/`tiltY`). Use `perfect-freehand` for the stroke outline.
  - Smoothing and thinning can be adjusted per pen in settings.
  - Accept: a stroke drawn with varying pressure visibly changes width. Width presets: 5 sizes per pen plus a slider.
- **Highlighter:** semi-transparent, drawn *behind* ink, with a straight-line option (hold at the end to straighten).
- **Vanishing ink (laser pen):** a glowing stroke that fades out over 0.4s, starting 2.5s after the last laser stroke ends. Strokes drawn in one burst fade together. The delay can be set from 1–5s. Vanishing ink is never saved.
- **Hover preview (supported iPads and Pencils):** when the Pencil hovers (pen `pointermove` with `buttons === 0`), show a ring the size and colour of the current tool. For the eraser, show the eraser circle. Hide it when hovering stops. Feature-detect it: no errors on iPads without hover.
- **Low latency:** use `getCoalescedEvents()` and `getPredictedEvents()` when available, feature-detected. Draw the live stroke on its own canvas layer with `desynchronized: true` where supported. Target: under 1 frame of rendering work per pointer event, and steady 60 fps while drawing on a page with 10,000 strokes.
- **Palm rejection:** while a pen is in use, touch never draws. A setting allows "draw with finger" for people without a Pencil.
- **Gestures:** two-finger tap = undo, three-finger tap = redo, two-finger drag = pan, pinch = zoom (10%–800%), double-tap with two fingers = fit page.
- **Undo/redo:** unlimited per page for the session, and kept across reloads for the last 200 actions per page.

### 2.2 Eraser
- **Stroke eraser:** removes whole strokes it touches.
- **Partial eraser:** splits strokes and removes only the touched part, using geometry, not pixels, so the result stays vector.
- **Size:** 3 presets plus a slider. Option: "switch back to the previous tool after erasing".
- **Quick eraser toggle:** a large button within thumb reach on the toolbar. This replaces Pencil double-tap. If a pencil exposes a barrel button as `buttons === 32` or similar, map it to the eraser when present (feature-detect).
- Accept: erasing half of a long stroke leaves two valid vector strokes, and undo restores the original.

### 2.3 Selection (lasso)
- Freeform lasso and rectangle selection. It selects strokes, shapes, text, images and stamps.
- Actions: move, resize (corner handles, Shift-equivalent toggle for keeping proportions), rotate, recolour, change width, duplicate, copy/paste (within and between pages and notebooks), delete, bring to front or send to back, convert to text with Claude.
- Accept: moving a selection of 2,000 strokes stays smooth.

### 2.4 Shapes
- **Snap on hold:** finish a stroke and hold still for 500ms (adjustable) and it becomes a clean line, arrow, circle, ellipse, rectangle, rounded rectangle, triangle, diamond or polygon. The shape keeps the pen colour and width.
  - Detection: test fits for line, ellipse and polygon corners and pick the best within tolerance. Unit-test it with recorded sample strokes.
- **Shape tool:** draw exact shapes by dragging.
- **Fill:** none, solid or 20% tint.

### 2.5 One-tap stamps (diagram library)
Tap a stamp, then tap the canvas to place it. It drops in as editable vector objects with live handles.
- **Basic:** box, rounded box, circle, diamond, triangle, line, arrow, double arrow, curved arrow, connector that snaps to object edges.
- **DSA:**
  - Array: N cells (ask for N, default 6), with index labels 0..N-1 toggleable
  - 2D matrix (rows × cols)
  - Singly linked list node, doubly linked list node, LL chain of N
  - Stack (vertical cells with a "top" marker), queue (horizontal, front and rear)
  - Binary tree node, complete binary tree template (depth 2–4)
  - Graph node and edge, directed and undirected, plus weight label
  - Hash table with K buckets and chaining
  - Recursion tree frame, and a call-stack frame
  - Pointer arrow labelled i / j / low / high / mid
- **Flowchart:** start/end, process, decision, input/output, connector.
- **Other:** table grid (rows × cols), Venn diagram (2 and 3), number line, coordinate axes.
- Recently used stamps sit at the top. Any selection can be saved as a custom stamp *(v1.1)*.

### 2.6 Text, images and stickies
- Text boxes with 3 fonts (sans, serif, mono), sizes, colour, bold and italic, and a code-block style with monospace and a tinted background.
- Images: from Photos, Files, camera or paste. Crop, rotate, resize, and set opacity. Images are downscaled to a maximum of 2048 px on the long edge and stored as WebP or JPEG blobs.
- Sticky notes: coloured squares with text that can be collapsed *(v1.1)*.

### 2.7 Colour
- A palette of 12 colours tuned for both themes, a custom picker (HSB plus hex), 8 recent colours, and favourites.
- Per-tool memory: each pen remembers its own colour and size.
- Ink colours swap automatically for legibility when switching between light and dark paper (black ↔ white only, and only if the user enables it).

### 2.8 Canvas, pages and paper
- **Notebook mode** per notebook: an infinite board, or fixed pages (A4 or Letter, portrait or landscape) scrolling vertically.
- **Paper templates:** blank, ruled (narrow or wide), grid (5 mm or 1 cm), dotted, Cornell, isometric, graph with axes, music staff *(v1.1)*.
- **Paper colours:** white, cream, dark grey, black, and the theme default.
- Page actions: add (before/after), duplicate, delete (to trash), reorder by dragging thumbnails, change template, bookmark.
- A ruler and protractor overlay that you rotate with two fingers. Strokes snap to the ruler edge.
- Focus mode hides all chrome. Tap a corner to bring it back.

### 2.9 Library
- Unlimited notebooks inside unlimited nested folders, with coloured covers (8 colours plus a custom image), tags, favourites and pinned items.
- Sort by modified, created or name. Grid and list views.
- Search across notebook titles, folder names, tags, text boxes, PDF text and Claude-converted handwriting.
- Trash keeps deleted items for 30 days, with restore and "empty trash". Emptying asks for confirmation.
- Accept: creating 500 notebooks keeps the library smooth (virtualised grid).

### 2.10 PDF
- Import a PDF as a new notebook, or insert its pages into an existing notebook. Render with `pdfjs-dist` in a worker, lazily by page, cached as bitmaps at 2× the display size, and re-rendered when zoomed past 2×.
- Extract PDF text at import time for search.
- Write on top of the PDF. The PDF stays the background layer.
- **Export:** a page, a page range or a whole notebook to PDF with `pdf-lib`. Ink is exported as **vector paths**, not images. Backgrounds and PDF pages are kept. Also export a page as PNG.
- Share through the iPad share sheet (`navigator.share` with files) or download.
- Accept: a 200-page PDF imports in the background with a progress bar, the first page is usable within 3s, and memory stays stable while scrolling.

### 2.11 Audio synced to ink
- Record audio while writing (MediaRecorder). Each stroke stores its time offset in the recording.
- On playback, strokes appear or highlight in sync. Tapping a stroke in "audio mode" jumps to that moment.
- Recordings are stored per page as blobs, with a list, rename and delete.

### 2.12 Claude assistant
- Settings: the user pastes an Anthropic API key, stored in IndexedDB only. It is never exported in backups unless the user ticks "include API key". It is never logged and never placed in a URL.
- Model picker, defaulting to the newest Sonnet model, with Haiku for cheap actions. Model IDs live in one config file so they're easy to update. Check the current IDs with context7 or the Anthropic docs.
- Calls go directly from the browser to the Anthropic Messages API. Check the current CORS and browser-access header requirements in the docs before writing this.
- The side panel has these actions. Each sends the current page or selection, rendered to PNG, plus a short system prompt:
  - **Explain this page**
  - **Check my dry run / solution**: spots the first wrong step in a DSA trace or a maths derivation
  - **Convert handwriting to text**: the text goes into a text box and into search
  - **Quiz me**: 5 questions from this notebook
  - **Summarise this notebook** *(v1.1)*
  - **Free chat** about the page
- Render replies as sanitised Markdown: no raw HTML, and code blocks get monospace styling. Show the token usage for each reply.
- Errors (no key, bad key, rate limit, offline) show a clear message and never break the canvas.

### 2.13 Saving, history and backup
- **Autosave:** every stroke is committed to IndexedDB when the Pencil lifts (batched in one transaction, under 16ms). Losing at most the stroke currently being drawn is acceptable, and nothing more.
- **Crash recovery:** on reopen, go back to the same notebook, page, zoom and tool.
- **Version history:** an automatic page snapshot every 10 minutes of editing, plus on close. Keep the last 20 per page. Show them in a timeline with preview and restore.
- **Persistent storage:** call `navigator.storage.persist()` on first run, show the current usage from `navigator.storage.estimate()`, and warn at 80%.
- **Backup:** "Back up everything" writes a single `.inkpad` file (a zip of JSON plus blobs) through the share sheet, so it can be saved to Files or iCloud Drive. Restore merges or replaces, with a preview of what it contains. A weekly reminder appears if no backup has been made, and can be dismissed.
- **Per-notebook export/import** using the same format.

### 2.14 App shell, themes and settings
- Light, dark and follow-system themes, with matching paper defaults.
- Toolbar: a compact top bar with tools in the centre, and optional floating tool rings that can be dragged to either side. Left-handed mode mirrors it.
- Settings: pens, gestures, the vanishing-ink delay, the snap hold time, palm rejection, the Claude key and model, storage, backup, theme, left-handed mode, and About (version, non-goals, licences).
- Magic Keyboard shortcuts: ⌘Z / ⇧⌘Z, ⌘C / ⌘V, B pen, E eraser, H highlighter, L lasso, S shapes, T text, [ ] size, ⌘F search.
- Accessibility: every control is labelled, has a visible focus ring for the keyboard, respects reduced motion, and passes 4.5:1 contrast on chrome.

### 2.15 Design direction
- Character: calm, exact, a little warm. World: paper, ink and a quiet desk lamp. One accent colour: ink blue in light mode, a warm amber in dark mode. Neutral chrome. The colour lives in the user's ink.
- No gradients, glows, emoji icons or bouncy animations. Use one icon set (lucide) at one size and stroke.
- Every chrome element sits on a 4px spacing grid. Hit targets are at least 44×44 px.
- Run `/unslop` as Section 0 describes.

---

## 3. Platform notes for iPad Safari (verify each one during build)
- Pointer events: `pointerType === "pen"`, `pressure`, `altitudeAngle`, `azimuthAngle`. Set `touch-action: none` on the canvas.
- Disable text selection, the long-press callout and double-tap zoom on the canvas (`user-select: none`, `-webkit-touch-callout: none`, the viewport meta tag).
- Home Screen web app: a manifest with `display: standalone`, `apple-touch-icon` PNGs (180 px), and status bar handling with safe-area insets.
- Storage: web apps on the Home Screen keep their IndexedDB, but data is lost if the app is deleted from the Home Screen or the Safari website data is cleared. Say this in onboarding and in Settings.
- Canvas memory: keep the total canvas area and the bitmap cache within a budget (for example, a 256 MB estimate). Release offscreen page bitmaps first, oldest first.
- Each notebook has a stable URL path so that reloads land back in place.

---

## 4. Tech stack
- **Vite** with **TypeScript** (strict). No UI framework: vanilla TS modules with a small reactive store. If you think a framework would clearly help, propose Preact and ask me first.
- `vite-plugin-pwa` (Workbox) for the service worker and precaching. Every asset, including the pdf.js worker and fonts, must be precached for offline use.
- `perfect-freehand` for stroke outlines.
- `pdfjs-dist` to render and read PDFs, and `pdf-lib` to export PDFs.
- `idb` as the IndexedDB wrapper.
- `fflate` for the zipped backup format.
- `marked` plus `DOMPurify` for Claude's replies.
- `lucide` icons (only the icons used, tree-shaken).
- Tests: **Vitest** (unit tests) and **Playwright** (end-to-end, WebKit plus Chromium).
- Lint and format: ESLint plus Prettier, enforced in CI.
- Fonts: self-hosted (for example, Inter or Geist for the UI, with a serif and a mono for text boxes). No CDN requests at runtime.

Before using any of these, look up its current docs with context7 and use the current major version.

---

## 5. Architecture

### 5.1 Rendering
- Per page, three canvas layers: **background** (paper template or PDF bitmap), **committed ink** (cached in 512×512 tiles, redrawn only when dirty), and **live** (the current stroke, lasso, hover ring and vanishing ink).
- A spatial index (grid buckets or an R-tree) for strokes, used for hit-testing, erasing, lasso selection and tile invalidation.
- Draw only what's in the viewport plus one screen of margin. Pages and tiles outside that margin are freed under memory pressure.
- Stroke geometry is stored in page coordinates (points with x, y, pressure, time). Outlines are computed and cached, never stored.

### 5.2 Data model (TypeScript, stored in IndexedDB)
```ts
type ID = string; // ULID

interface Folder   { id: ID; parentId: ID | null; name: string; color?: string; createdAt: number; updatedAt: number; deletedAt?: number }
interface Notebook { id: ID; folderId: ID | null; title: string; cover: Cover; mode: "infinite" | "paged";
                     paper: PaperSpec; tags: string[]; favorite: boolean; pinned: boolean;
                     pageOrder: ID[]; createdAt: number; updatedAt: number; deletedAt?: number }
interface Page     { id: ID; notebookId: ID; paper: PaperSpec; size?: { w: number; h: number };
                     background?: { kind: "pdf"; assetId: ID; pageIndex: number }; bookmarked: boolean;
                     updatedAt: number }
interface Stroke   { id: ID; pageId: ID; tool: "pen" | "highlighter"; pen: "ballpoint" | "fountain" | "brush" | "mono";
                     color: string; size: number; opacity: number; points: Float32Array; // x,y,p,t interleaved
                     bbox: [number, number, number, number]; z: number; audioOffsetMs?: number; createdAt: number }
interface Item     { id: ID; pageId: ID; kind: "shape" | "stamp" | "text" | "image";
                     data: unknown; transform: [number, number, number, number, number, number];
                     bbox: [number, number, number, number]; z: number }
interface Asset    { id: ID; kind: "image" | "pdf" | "audio"; mime: string; blob: Blob; meta: Record<string, unknown> }
interface Snapshot { id: ID; pageId: ID; createdAt: number; data: Blob } // compressed page state
interface UndoLog  { pageId: ID; entries: unknown[] } // last 200 actions
interface Setting  { key: string; value: unknown }
```
IndexedDB stores: `folders`, `notebooks`, `pages`, `strokes` (indexed by `pageId`), `items` (indexed by `pageId`), `assets`, `snapshots` (indexed by `pageId`), `undo`, `settings`, `search` (a token → ids index). Version the schema and write migrations with tests.

### 5.3 Folder layout
```
inkpad/
├─ docs/
│  ├─ BRIEF.md            # this file
│  ├─ SPEC.md             # from brainstorming
│  └─ plans/              # from writing-plans
├─ public/
│  ├─ icons/              # 180, 192, 512, maskable
│  └─ fonts/
├─ src/
│  ├─ main.ts
│  ├─ app/                # shell, router, store, theme, settings
│  ├─ canvas/             # layers, viewport, tiles, spatial index, renderer
│  ├─ input/              # pointer handling, gestures, hover, palm rejection
│  ├─ tools/              # pen, highlighter, laser, eraser, lasso, shapes, stamps, text, image, ruler
│  ├─ shapes/             # recogniser + stamp definitions
│  ├─ library/            # folders, notebooks, search, trash
│  ├─ pdf/                # import (pdf.js worker), export (pdf-lib)
│  ├─ audio/              # recorder, sync playback
│  ├─ claude/             # client, prompts, panel, markdown rendering
│  ├─ storage/            # idb schema, migrations, autosave, snapshots, backup/restore
│  ├─ ui/                 # components, toolbar, sheets, dialogs, icons
│  └─ styles/             # tokens.css, base.css
├─ tests/
│  ├─ unit/               # Vitest
│  ├─ e2e/                # Playwright
│  └─ fixtures/           # sample strokes, sample PDFs (small, generated)
├─ .github/workflows/deploy.yml
├─ index.html
├─ vite.config.ts
├─ playwright.config.ts
├─ tsconfig.json
├─ package.json
├─ .gitignore
├─ LICENSE                # MIT
└─ README.md
```

---

## 6. Performance budgets (checked by tests)
- Pointer event to live-stroke paint: under 8ms of main-thread work.
- Pan and zoom on a page with 10,000 strokes: 60 fps (measured with a Playwright trace in Chromium; spot-checked on the iPad).
- Committing a stroke to IndexedDB: under 16ms.
- Cold start to an interactive library: under 1.5s on the iPad after the first load.
- 200-page PDF: first page in under 3s, the rest load in the background, and memory stays bounded.
- Size budget: initial JS under 250 KB gzip, excluding pdf.js, which loads on demand.

---

## 7. Security and privacy
- No analytics, no trackers, no external requests except to the Anthropic API when the user triggers Claude.
- A Content Security Policy meta tag that allows only `self`, plus `connect-src https://api.anthropic.com`.
- Sanitise all Markdown from Claude (DOMPurify). Never use `innerHTML` with unsanitised content.
- The API key is never part of URLs, logs, errors or backups (unless the user opts in).
- Validate imported backup files: check the schema, apply size limits, and reject anything unexpected.

---

## 8. Hosting on GitHub Pages
- Repo: `gopalscode/inkpad` (public). **Ask before creating it.**
- Vite `base` is `/inkpad/`, and the PWA scope and start URL are `/inkpad/`.
- Deploy with GitHub Actions: on every push to `main`, run lint → typecheck → unit tests → build → deploy to Pages. Use the official Pages actions (`actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`). Check their current major versions before writing the workflow.
- In the repo settings, Pages → Source = **GitHub Actions**. Tell me exactly when to click this, or do it with `gh api` after asking.
- Live URL: `https://gopalscode.github.io/inkpad/`. This URL must never change, because the iPad's notes are tied to it.
- Service worker updates: when a new version is available, show a small "Update ready" toast and apply it on tap or on the next launch. Never reload in the middle of a stroke.

---

## 9. Git conventions
- Branches: `main` is always deployable. Use `feat/<name>`, `fix/<name>` and `chore/<name>` branches and merge them into `main` after `/code-review`.
- Commits: Conventional Commits (`feat:`, `fix:`, `test:`, `perf:`, `docs:`, `chore:`), small and focused.
- Tag a release at each milestone: `v0.1.0` … `v1.0.0`, with a CHANGELOG entry.
- `.gitignore` covers: `node_modules/`, `dist/`, `coverage/`, `playwright-report/`, `test-results/`, `.DS_Store`, `.env*`.
- Never commit API keys, real personal notes or large binaries. Test PDFs are generated by a script and kept small.

---

## 10. Testing plan

**Unit tests (Vitest)**
- Stroke model, outline caching, partial-eraser splitting (including the edge cases: erasing the start, the end, the middle, and the whole stroke).
- Shape recogniser against recorded fixtures: line, circle, rectangle, triangle, arrow and scribble, with no false snaps on scribbles.
- Undo/redo for every action type.
- IndexedDB schema migrations, autosave batching, snapshots.
- Backup round trip: export, wipe, restore, then deep-equal check.
- Claude client: request shape, error handling (mocked fetch), key never present in errors.

**End-to-end tests (Playwright, WebKit with an iPad Pro 11 device profile, plus Chromium)**
- Simulated pen strokes: dispatch `pointerdown/move/up` with `pointerType: "pen"` and varying `pressure`, then assert the stroke count and the variation in width.
- Palm rejection: touch events don't draw while the pen is active.
- Gestures: two-finger tap undoes, pinch zooms.
- Vanishing ink fades and is never saved.
- Reload in the middle of a session: every committed stroke is still there, and the view is restored.
- Stress: generate 10,000 strokes and check that panning stays smooth (trace) and memory stays bounded.
- Import a generated 200-page PDF, scroll the whole document, and export it.
- Offline: load once, go offline, reload, and the app works.
- Visual: screenshots of the library, the editor and settings in light and dark mode, attached to each milestone report.

**Manual iPad checklist (I do this on the device after each milestone)**
- Pressure feel, hover ring, palm rejection, latency, the eraser toggle, Home Screen install, offline launch, and a backup to Files.

---

## 11. Milestones
1. **v0.1 – Ink core:** project setup, CI, Pages deploy, PWA install, one infinite page, pens, pressure, palm rejection, pan/zoom, undo/redo, autosave and reload recovery.
2. **v0.2 – Tools:** highlighter, vanishing ink, hover ring, both erasers, lasso with transforms, colours and presets.
3. **v0.3 – Shapes and stamps:** snap on hold, shape tool, the full stamp library, ruler and protractor, text boxes.
4. **v0.4 – Library and pages:** folders, unlimited notebooks, paged mode and templates, thumbnails and reorder, search, trash, themes. **Then run `/unslop`.**
5. **v0.5 – Media:** images, PDF import and annotation, vector PDF export, PNG export, the share sheet.
6. **v0.6 – Safety:** version history, backup/restore, persistent storage, the storage meter, the update toast.
7. **v0.7 – Audio:** recording synced to ink, playback, tap-to-seek.
8. **v0.8 – Claude:** key setup, the panel, all actions, handwriting-to-text feeding into search.
9. **v0.9 – Polish:** keyboard shortcuts, left-handed mode, accessibility, performance budgets met, onboarding.
10. **v1.0 – Release:** `/unslop` pass, full test run, `/code-review`, README with install steps and screenshots, tag `v1.0.0`.

**Definition of done for every milestone:** all tests pass in CI, the Pages deploy is live, screenshots in both themes, no console errors, the performance budgets for that milestone are met, and the milestone is tagged.

---

## 12. Installing on the iPad (put this in the README)
1. Open `https://gopalscode.github.io/inkpad/` in Safari.
2. Tap Share → **Add to Home Screen**, keeping "Open as Web App" on if it's offered.
3. Open Inkpad once while online so it saves itself for offline use.
4. Always open it from the Home Screen icon.
5. In Settings → Backup, back up to an iCloud Drive folder regularly.
6. **Don't** delete the Home Screen icon or clear Safari's website data, because that deletes your notes.
7. Updates arrive automatically. Tap "Update ready" when it appears.

---

## 13. Open questions to settle in brainstorming
- App name and icon. "Inkpad" is a working title.
- Default notebook mode: infinite or paged A4.
- Toolbar style: top bar, floating rings, or both.
- Which accent colours to use.
- Whether audio recording is needed in v1.0 or can move to v1.1.
