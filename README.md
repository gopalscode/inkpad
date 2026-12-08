# Inkpad

Handwritten notes for iPad. Free, unlimited, offline and private. It runs as a Home Screen web
app, with no account and no server.

**Open it:** https://gopalscode.github.io/inkpad/

![A two-pointer dry run on ruled paper: an array diagram with two values circled in red, pointers
i and j, and a table of each step](docs/media/inkpad-light.png)

<table>
  <tr>
    <td><img src="docs/media/inkpad-dark.png" alt="The same note in dark mode" /></td>
    <td><img src="docs/media/inkpad-diagrams.png" alt="The Diagrams picker: basic shapes, data structures and flowchart blocks" /></td>
  </tr>
  <tr>
    <td>Dark mode. Default ink turns light, and every other colour stays as you chose it</td>
    <td>One-tap diagrams for arrays, matrices, lists, stacks, queues, trees, graphs and flowcharts</td>
  </tr>
</table>

## What it does

- **Ink that keeps up with the Pencil.** Four pens (ballpoint, fountain, brush, monoline) respond
  to pressure and tilt, plus a highlighter that always sits under your writing. Palm rejection,
  hover preview on iPad Pro, and a hold ring: rest the Pencil for half a second to change tools at
  the tip
- **An endless page.** Pan and pinch from 10% to 800%, on plain, dotted, ruled or grid paper
- **Shapes that clean themselves up.** Draw a rough circle, box, triangle or arrow and hold still:
  it snaps into a clean shape. Or place any of nine shapes with an outline, solid or tinted fill
- **Text boxes and tables** you type into, sitting on the same page as your ink
- **A ruler.** Two fingers turn it, and the Pencil draws a straight line along its edge
- **Diagrams in one tap.** Data structures for DSA practice, flowchart blocks, Venn diagrams,
  number lines and axes, each sized with a stepper and placed as one group
- **Edit anything.** A freeform or rectangle lasso moves, scales, rotates, copies and recolours
  ink and items together. Whole-stroke and partial erasers. Undo survives a reload
- **Saved as you go.** Every stroke is written to the iPad's storage the moment the Pencil lifts

## Not yet

Several notebooks, page-by-page notebooks, PDF import and export, search, backups and the Claude
assistant are planned for later milestones. Until backups arrive, your notes live only in Safari's
storage on this iPad.

## Install on iPad

1. Open https://gopalscode.github.io/inkpad/ in Safari.
2. Tap Share → **Add to Home Screen**, keeping "Open as Web App" on if it's offered.
3. Open Inkpad once while you're online, so it saves itself for offline use.
4. Always open it from the Home Screen icon. Notes made in a Safari tab stay in Safari.
5. Don't delete the Home Screen icon or clear Safari's website data, because that deletes your
   notes.

## Privacy

Inkpad makes no network requests once it is installed. It has no analytics, no trackers and no
account. A strict Content Security Policy enforces this. Your notes never leave the iPad.

## How it works

- TypeScript and Vite, with no UI framework. The app code is about 42 KB gzipped.
- Strokes are smoothed with perfect-freehand and drawn on a live canvas layer while you write.
  When the Pencil lifts, they are committed into cached 512 px tiles.
- Shapes, text, tables and diagrams are vector items. They live in the same model as ink, so the
  lasso, undo, eraser and z order treat both alike.
- Every change is a command (add, remove, replace, transform or style). One history list drives
  undo and redo and is saved to IndexedDB with the page.
- It is an offline-first PWA: a service worker precaches the build, and IndexedDB holds strokes,
  items, history and settings.

## Develop

```bash
npm ci
npm run dev       # http://localhost:5173/inkpad/
npm test          # unit tests (Vitest)
npm run e2e       # end-to-end tests (Playwright: WebKit iPad and Chromium)
```

The product spec is in `docs/BRIEF.md` and `docs/SPEC.md`. Milestone plans are in `docs/plans/`.

## Licence

MIT
