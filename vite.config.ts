/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

/** Short commit id shown in the debug log, so a device can prove which build it runs. */
const BUILD = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'dev';
  }
})();

// SPEC §8.11. Injected only into production builds: Vite's dev server injects inline <style> tags.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self' https://api.anthropic.com",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  define: { __INKPAD_BUILD__: JSON.stringify(BUILD) },
  base: '/inkpad/',
  build: { target: 'es2022', sourcemap: true },
  plugins: [
    {
      name: 'inkpad-csp',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
      ],
    },
    VitePWA({
      injectRegister: 'script',
      // No update prompt exists yet, and 'prompt' left new builds waiting until every window was
      // closed (iPadOS keeps Home Screen apps alive). With skipWaiting below a new build activates
      // on download; the plain registration script never reloads, so it applies on the next launch.
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg', 'fonts/*.woff2'],
      manifest: {
        name: 'Inkpad',
        short_name: 'Inkpad',
        description: 'Handwritten notes for iPad. Free, offline and private.',
        id: '/inkpad/',
        scope: '/inkpad/',
        start_url: '/inkpad/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#fbfaf7',
        theme_color: '#fbfaf7',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // vite-plugin-pwa 2 only sets these for autoUpdate when injectRegister is 'auto'
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'happy-dom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
