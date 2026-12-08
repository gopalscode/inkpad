# Inkpad: Spec

Status: approved for planning, 2026-12-08
Source of truth for features: [BRIEF.md](BRIEF.md). This spec does not repeat the feature list. It records the intent, the decisions made in brainstorming, how the brief maps onto what iPad Safari can really do, and the calls left to the builder. Where this spec and the brief disagree, this spec wins.

---

## 1. Intent

A free, unlimited, private handwriting app for one person: a CS student on an iPad with an Apple Pencil. They use it for lecture notes, Striver A2Z DSA practice (dry runs, recursion trees, graphs, arrays) and annotating lecture PDFs. It runs as a Home Screen web app from GitHub Pages and never needs a server.

**Why:** GoodNotes and Notability cap their free plans (3 notebooks, 5 notes). Inkpad removes the cap and keeps every note on the device.

**Success looks like:** the owner stops opening GoodNotes. Writing feels immediate, nothing is ever lost, and DSA diagrams take one tap instead of five minutes of drawing boxes.

**Anti-goals** (failure even if it technically works):
- Losing a committed stroke, for any reason.
- Feeling like a generic AI-built web app: gradients, glows, emoji, bouncy motion, inconsistent spacing.
- Any network request the user didn't trigger.
- A URL change that strands notes (`https://gopalscode.github.io/inkpad/` is permanent).

---

## 2. Decisions from brainstorming

| Question (BRIEF §13) | Decision | Reason |
|---|---|---|
| Name | **Inkpad** stays. | Short and plain. The URL is fixed regardless. |
| Icon | A single nib mark in the accent colour on the paper colour, flat. | Matches "paper, ink, desk lamp". Builder draws it as SVG and exports the PNG sizes. |
| Default notebook mode | **Infinite.** The New Notebook sheet offers Infinite / Paged as a one-tap toggle. | Owner's choice. |
| Toolbar | **Top bar by default**, floating tool ring optional (Settings → Toolbar). Left-handed mode mirrors both. | The brief already asks for both. Top bar is the predictable default; the ring is for people who want tools by their hand. |
| Accent | Light: ink blue `#2F5BD3`-ish. Dark: warm amber `#E0A04A`-ish. Builder tunes exact values to pass 4.5:1 on chrome. | Brief §2.15. |
| Audio (§2.11) | **Moved to v1.1.** | Safari stops `MediaRecorder` when the screen locks or the app is backgrounded, so long lectures would silently cut off. Doing that well (segments, a paused banner, resume) is its own project. `Stroke.audioOffsetMs` stays in the schema so v1.1 needs no migration. About lists it as "coming in v1.1". |
| Workflow | Owner gave full permission: no confirmation stops for repo creation, pushes, Pages setup or dependency additions. The builder reports what it did after each milestone. | Owner's instruction, 2026-12-08. |

**Milestones** (replaces BRIEF §11 numbering after M6):
1. v0.1 Ink core
2. v0.2 Tools
3. v0.3 Shapes and stamps
4. v0.4 Library and pages, then `/unslop`
5. v0.5 Media (images, PDF import/annotate, vector PDF export, PNG, share)
6. v0.6 Safety (version history, backup/restore, persistent storage, storage meter, update toast)
7. v0.7 Claude
8. v0.8 Polish (shortcuts, left-handed, a11y, perf budgets, onboarding)
9. v1.0 Release

---

## 3. Platform reality (iPad Safari)

Each line is the expected behaviour; the builder verifies it in M1 with a feature-detection page and records the result in `docs/platform-notes.md`. If a feature is missing, the fallback ships and the feature stays feature-detected so it lights up when Safari adds it.

| Brief asks for | Expected in iPadOS Safari | Plan |
|---|---|---|
| `pressure`, `altitudeAngle`, `azimuthAngle` | Supported for `pointerType: "pen"`. | Use directly; tilt fallback from `tiltX/tiltY`. |
| `getCoalescedEvents()` | Supported in current Safari. | Use when present. |
| `getPredictedEvents()` | Likely not supported. | Feature-detect. Fallback: draw the live stroke's last segment extended by one frame of velocity (cheap linear prediction), replaced on the next event. |
| `desynchronized: true` canvas | Likely ignored by WebKit. | Pass it anyway; latency comes from a tiny live layer that only redraws the current stroke's tail. |
| Pencil hover | Pen `pointermove` with `buttons === 0` on M2+ iPads with Pencil 2 / Pro. | Feature-detect by observing the first such event; never assume. |
| Barrel button / double-tap / squeeze | Not delivered to web apps. | Big quick-eraser button. Map `buttons & 32` only if ever observed. |
| Two-, three-finger taps | Touch events arrive; no OS conflict inside a standalone web app. | Custom gesture recogniser on touch pointers. |
| Storage | IndexedDB persists for Home Screen apps; lost if the icon is deleted or site data cleared. `navigator.storage.persist()` exists. | Onboarding + Settings warning; backup reminders. |
| Share files | `navigator.share({ files })` supported. | Fallback: `<a download>`. |
| Claude from the browser | Anthropic allows direct browser calls with the `anthropic-dangerous-direct-browser-access: true` header. | Builder confirms the header and current model IDs in the Anthropic docs at M7. |

---

## 4. Approaches considered

### 4.1 Rendering
| Option | Trade-off | Verdict |
|---|---|---|
| **Canvas 2D, three layers, committed ink cached in 512 px tiles** | Proven (Excalidraw, tldraw-style raster caches), simple, good on WebKit. Tiles keep pan/zoom cheap at 10k strokes. | **Chosen** (also the brief's design). |
| SVG DOM per stroke | Easy hit-testing and vector export, but 10k DOM nodes kill pan/zoom on iPad. | Rejected. |
| WebGL | Fastest at scale, but pressure-shaped outlines, text and PDF compositing all get much harder; WebKit WebGL quirks. | Rejected for v1; tiles are the escape hatch if needed. |

### 4.2 UI layer
Vanilla TypeScript modules with a tiny signal-based store (as the brief says). Preact was considered for the library and settings screens; rejected for now because the hot paths (canvas, input) gain nothing from it and the 250 KB budget is tight. Revisit only if the library screen code passes ~1.5k lines of DOM wiring.

### 4.3 Storage
One IndexedDB record per stroke, indexed by `pageId` (brief's model), written in one transaction per pen-up. Alternative was one blob per page rewritten on every change: simpler, but rewriting a 10k-stroke page on every stroke breaks the 16 ms commit budget. Per-stroke records chosen.

---

## 5. Builder's calls (decided here, change only with reason)

- **Coordinate space:** page units = CSS px at 100% zoom. Infinite pages have no size; paged pages are A4 595×842 / Letter 612×792 points scaled ×(96/72).
- **IDs:** ULID, generated client-side (a ~40-line local implementation, no dependency).
- **Undo model:** command objects (`add`, `remove`, `replace`, `transform`, `style`) holding before/after data, so partial-erase undo is a `replace` of 1 stroke by N. Persisted per page as the last 200 commands in the `undo` store, written in the same transaction as the stroke change.
- **Autosave contract:** pen-up → one `readwrite` transaction on `strokes` + `undo` + `pages.updatedAt`. The UI never waits on it; an in-memory write queue retries on failure and shows a non-blocking "Not saved" badge if IndexedDB is unavailable.
- **View restore:** last notebook, page, zoom, pan and tool are stored in `settings` on `visibilitychange: hidden` and every 2 s while dirty.
- **Routing:** hash-free paths under `/inkpad/` (`/inkpad/n/<notebookId>`), with a GitHub Pages `404.html` that redirects into the SPA so reloads land in place.
- **Spatial index:** uniform grid buckets of 256 page units. Simpler than an R-tree and fine for handwriting density.
- **Partial eraser:** treat the eraser path as a capsule; split each hit stroke's polyline at entry/exit points using segment–circle intersection; drop pieces shorter than 2 points.
- **Shape recogniser:** resample to 64 points; score line (total-least-squares residual), ellipse (algebraic fit residual / closure), polygon (Douglas–Peucker corner count 3–6 + closure); pick the best under tolerance, else keep the ink. Scribble guard: path length / bbox diagonal > 6 → no snap.
- **Stamps:** defined as data (a list of primitive shapes + text labels + parameter schema), rendered by the same item renderer as shapes. Placement asks for parameters (N, rows×cols, depth) in a small popover.
- **PDF export:** ink as filled vector paths from the perfect-freehand outline (`pdf-lib` `drawSvgPath`), stamps/shapes as paths, text as embedded fonts.
- **Backup format:** `.inkpad` = zip with `manifest.json` (format version, counts, created time), `db/*.json` per store, `assets/<id>` blobs. Restore validates the manifest, counts and size caps before touching the DB.
- **Fonts:** Inter (UI and sans), Source Serif 4, JetBrains Mono, self-hosted woff2 subsets.
- **Testing on real hardware:** the owner runs the manual checklist (BRIEF §10) on each Pages deploy; automated E2E runs in Playwright WebKit with the iPad Pro 11 profile and synthetic pen events.

## 6. Left to the builder
Exact colours and spacing tokens within the design direction; tile cache budget numbers; the gesture recogniser's timing thresholds; file and module boundaries inside the brief's folder layout; test fixture contents.

## 7. Constraints carried from the brief
Everything in BRIEF §1 hard constraints, §6 performance budgets, §7 security and privacy, §8 hosting and §9 git conventions applies unchanged, except: confirmation stops are lifted (§2 above) and audio is v1.1.

---

## 8. Review resolutions (fresh-eyes review, 2026-12-08)

These override anything above or in the brief.

1. **Routing:** query routing, not paths: `/inkpad/?n=<notebookId>&p=<pageId>`. No `404.html` hack. Manifest `scope` and `start_url` = `/inkpad/`; Workbox `navigateFallback: index.html` so any navigation under scope works offline. This satisfies BRIEF §3 "stable URL" (the query is stable).
2. **Commit budget:** "under 16 ms" means main-thread time from `pointerup` to the transaction being issued. The transaction is opened synchronously inside the `pointerup` handler, so iOS killing the app afterwards can only lose an in-flight write, never a queued one. Transaction-complete time is measured and reported (target p95 < 50 ms on iPad), not gated. The queue is also flushed on `pagehide` and `visibilitychange: hidden`.
3. **PDF export:** add `@pdf-lib/fontkit` (allowed dependency). Text boxes export with embedded, subsetted fonts (real text, searchable). Highlighters export as paths with opacity, drawn beneath ink; there is no multiply blend in PDF export (accepted difference). PDF backgrounds come from the stored source blob via `embedPdf`/`embedPages`, so they stay vector. Images embed as JPEG/PNG (WebP is re-encoded to PNG at export time).
4. **Infinite notebooks have exactly one page** with no `size`. Page actions, thumbnails and reorder are paged-only and hidden for infinite notebooks. The paper template tiles across the infinite page. **PDF import always creates a paged notebook**; "insert PDF pages" is offered only for paged notebooks.
5. **Undo storage is compact:** `transform` stores ids + matrix, `style` stores ids + old/new style values, `remove` stores the removed objects (needed to restore), `replace` stores the originals + new ids. Items (shapes, text, stamps, images) use the same commands as strokes and are persisted the same way. The persisted log per page is capped at 200 entries **and** 2 MB; the oldest entries drop first. The in-session log is unlimited in memory.
6. **Live → tile handoff:** on pen-up the finished stroke is rasterised into its intersecting tiles synchronously (one stroke is cheap), then the live layer is cleared in the same frame. No flash. Full tile rebuilds happen only on zoom-level change, off the input path (idle callback / rAF slices).
7. **Text and item commit points:** text edits commit on 500 ms of typing inactivity, on blur and on `pagehide`. Item transforms commit on handle release. These are the only non-pen commit points.
8. **Storage honesty:** the Safari tab and the Home Screen app have separate storage. When not running standalone (`display-mode: standalone` / `navigator.standalone` false), show a persistent "Add Inkpad to your Home Screen. Notes made in a Safari tab won't move to the app." banner. The storage meter labels `estimate()` figures as approximate.
9. **Dependencies and skills:** permission covers `@pdf-lib/fontkit`, `fake-indexeddb` and `happy-dom` (test only). The ULID helper is local code. The egm review step was run with the egm implementation-readiness reviewer; Playwright runs via `npx playwright test` because the plugin isn't connected.
10. **What CI enforces:** lint, typecheck, unit tests, functional E2E in WebKit (iPad Pro 11 profile) and Chromium, and the bundle-size budget. Performance traces run in Chromium as a regression guard only. iPad feel and performance (pressure, hover, latency, 60 fps) are verified on the manual checklist, and WebKit E2E does not claim to cover them.
11. **CSP (meta tag):** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self' https://api.anthropic.com; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'`. Runtime styles are set through the CSSOM, never inline style attributes. The service worker is registered from an external script (`injectRegister: 'script'`). `frame-ancestors` can't be set from a meta tag on Pages (accepted).
12. **Scope drift:** no `src/audio/` folder in v1.0; `Asset.kind` keeps `"audio"` for v1.1. Search in M4 covers titles, folders, tags and text boxes. PDF text joins in M5 and Claude-converted handwriting in M7.

---

## 9. Feature map against Notes, OneNote, GoodNotes and Notability (2026-12-08)

The owner asked for parity with the apps people already love, and for a repo people respect. This section records the comparison and how each gap is scheduled. It overrides the milestone list in §2 where they differ.

| Feature | Notes | OneNote | GoodNotes / Notability | Inkpad |
|---|---|---|---|---|
| Pressure pens, highlighter, erasers, lasso with transforms, colours | yes | yes | yes | **done (v0.2)** |
| Laser pointer, hover preview | yes | partial | yes | **done (v0.2)** |
| Quick tool switch at the Pencil | double-tap / squeeze | double-tap | double-tap | **hold ring (v0.2)**: Safari never passes double-tap or squeeze to web pages |
| Paper styles on an endless board (plain, dotted, ruled, grid) | lines and grids | rule lines, grid | templates | **M3** (moved up from M4) |
| Shape snap, shape tool, ruler | yes | yes | yes | M3 |
| Tables you can resize and type into | yes | yes | no | **M3**, as a table item (not only a stamp) |
| One-tap DSA and flowchart diagrams | no | no | no | M3: Inkpad's own edge |
| Text boxes | yes | yes | yes | M3 |
| Notebooks, folders, page list, quick switcher between notes | folders | notebooks, sections, pages | notebooks, tabs | **M4**, with a sidebar and a quick switcher |
| Paged notebooks and page templates (Cornell, isometric and more) | no | page templates | yes | M4 |
| Search, tags, favourites, trash | yes | yes | yes | M4 |
| Images, PDF import and annotation, PDF and PNG export | yes | yes | yes | M5 |
| Version history and backup | iCloud | OneDrive | iCloud | M6, local and private |
| Handwriting to text, search inside handwriting, maths help | yes | yes | yes | M7 via the owner's own Claude key |
| Textured pencil pen | yes | yes | yes | M8 |
| Zoom writing window | no | no | GoodNotes | M8 |
| Links between pages | yes | yes | no | v1.1 |
| Audio synced to ink | no | partial | Notability | v1.1 (see §2) |
| Sticky notes, custom stamps, flashcards | partial | no | GoodNotes | v1.1 |
| Real-time collaboration and cloud sync | iCloud | yes | yes | **not planned**: no server, notes stay on the device |

**Milestones from here:**
3. v0.3 Paper and diagrams: paper styles for the board, shape snap and shape tool, stamps, table items, text boxes, ruler.
4. v0.4 Library: notebooks and folders, sidebar page list and quick switcher, paged mode and templates, search, trash. Then `/unslop`.
5. v0.5 Media. 6. v0.6 Safety. 7. v0.7 Claude. 8. v0.8 Polish (adds the pencil pen and the zoom window). 9. v1.0 Release.

**A repo people respect:** the README leads with a short screen recording and real screenshots in both themes, states plainly what Inkpad does and doesn't do, and explains install, privacy and architecture. It's updated at every milestone, not only at v1.0.
