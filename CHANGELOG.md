# Changelog

## v0.1.0 — Ink core (2026-12-08)

- Four pens (ballpoint, fountain, brush, monoline) with Pencil pressure and tilt, drawn with
  perfect-freehand on a low-latency live layer and committed into 512 px canvas tiles
- Infinite dotted page with pan, pinch zoom (10%–800%) and fit to ink
- Palm rejection: touches are ignored while the Pencil is down, for 600 ms after it lifts, and
  whenever the contact is palm-sized
- Gestures: two-finger tap undoes, three-finger tap redoes, two-finger double tap fits the page
- Undo and redo that survive a reload (last 200 steps)
- Every stroke is saved to IndexedDB the moment the pen lifts; lost connections reconnect and
  replay in order, and the app still opens (marked Not saved) when storage is unavailable
- Installable offline PWA with a strict Content Security Policy and no network requests
