# Inkpad

Handwritten notes for iPad. Free, unlimited, offline and private. Runs as a Home Screen web app.

**Live:** https://gopalscode.github.io/inkpad/

## Install on iPad

1. Open https://gopalscode.github.io/inkpad/ in Safari.
2. Tap Share → **Add to Home Screen**, keeping "Open as Web App" on if offered.
3. Open Inkpad once while online so it saves itself for offline use.
4. Always open it from the Home Screen icon. Notes made in a Safari tab stay in Safari.
5. Don't delete the Home Screen icon or clear Safari's website data: that deletes your notes.

## Develop

```bash
npm ci
npm run dev       # http://localhost:5173/inkpad/
npm test          # unit tests (Vitest)
npm run e2e       # end-to-end (Playwright: WebKit iPad + Chromium)
```

See `docs/BRIEF.md` and `docs/SPEC.md` for the product spec.

## Licence

MIT
