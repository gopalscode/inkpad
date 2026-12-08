# Changelog

## v0.2.0 — Tools (2026-12-08)

- Tool tray with every tool drawn as a real object. Tap the tool in hand for its options: width
  presets, width and opacity sliders, eraser mode and size, lasso shape, and laser fade time
- Colour picker: 12 swatches, recents, favourites, and a custom colour from a saturation and
  brightness square, hue strip or hex code. Default ink turns light in dark mode
- Highlighter that always sits beneath ink; hold the Pencil still to snap the line straight
- Whole-stroke and partial erasers, with an option to return to the previous tool. Each erase
  is one undo step
- Lasso (freeform or rectangle): move, scale and rotate with handles, then copy, duplicate,
  paste, delete, bring to front, send to back or recolour, each one undo step
- Laser pointer whose ink fades together a moment after you stop, and is never saved
- Pencil hover preview on iPad Pro, and a hold ring: hold the Pencil still for half a second to
  switch tools at the tip, or tap its centre to swap back to the previous tool
- Keyboard: B, H, E and L switch tools; [ and ] change the size
- Tool settings are remembered across launches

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
