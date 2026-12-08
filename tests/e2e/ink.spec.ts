import { expect, test, type Page } from '@playwright/test';
import {
  count,
  drawPen,
  flush,
  line,
  penThenTouchTap,
  pointer,
  touchTap,
  view,
  type Hook,
} from './helpers/pen';

/** Gestures are ignored for 600 ms after pen activity (PALM_GUARD_MS). */
const PALM_GUARD_WAIT = 650;

async function open(page: Page) {
  await page.goto('./?e2e=1');
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('a pressure stroke commits one stroke whose fountain width varies more than 2x', async ({ page }) => {
  await page.getByRole('button', { name: 'Fountain' }).click();
  await drawPen(
    page,
    line(100, 300, 500, 300, 60, (f) => 0.1 + 0.9 * f),
  );
  expect(await count(page)).toBe(1);
  const ratio = await page.evaluate(() => {
    const h = (window as unknown as { __inkpad: Hook }).__inkpad;
    const s = h.strokes()[0]!;
    const o = h.outline(s.id)!;
    const xs = [s.points[0]!, s.points.at(-4)!];
    const span = xs[1]! - xs[0]!;
    const width = (a: number, b: number) => {
      let max = 0;
      const y0 = s.points[1]!;
      for (const [x, y] of o)
        if (x! >= xs[0]! + span * a && x! <= xs[0]! + span * b) max = Math.max(max, Math.abs(y! - y0));
      return max * 2;
    };
    return width(0.75, 0.85) / width(0.15, 0.25);
  });
  expect(ratio).toBeGreaterThan(2);
});

test('touches during a pen stroke neither draw nor undo (palm rejection)', async ({ page }) => {
  await pointer(page, 'pointerdown', { pointerType: 'pen', pointerId: 2, x: 100, y: 100 });
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 50, x: 400, y: 500 });
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 51, x: 450, y: 520 });
  await pointer(page, 'pointermove', { pointerType: 'pen', pointerId: 2, x: 200, y: 150 });
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 50, x: 400, y: 500 });
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 51, x: 450, y: 520 });
  await pointer(page, 'pointerup', { pointerType: 'pen', pointerId: 2, x: 200, y: 150 });
  expect(await count(page)).toBe(1);
});

test('a lone finger does not draw', async ({ page }) => {
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 60, x: 100, y: 100 });
  await pointer(page, 'pointermove', { pointerType: 'touch', pointerId: 60, x: 300, y: 200 });
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 60, x: 300, y: 200 });
  expect(await count(page)).toBe(0);
});

test('two-finger tap undoes and three-finger tap redoes', async ({ page }) => {
  await drawPen(page, line(100, 100, 300, 120, 10));
  await drawPen(page, line(100, 200, 300, 220, 10));
  await page.waitForTimeout(PALM_GUARD_WAIT);
  await touchTap(page, 2);
  expect(await count(page)).toBe(1);
  await touchTap(page, 3);
  expect(await count(page)).toBe(2);
});

test('a hand landing right after the pen lifts does not undo', async ({ page }) => {
  await penThenTouchTap(page, line(100, 100, 300, 120, 10), 2);
  expect(await count(page)).toBe(1);
});

test('a two-finger double tap fits the page and keeps every stroke', async ({ page }) => {
  await drawPen(page, line(100, 100, 300, 120, 10));
  await drawPen(page, line(100, 200, 300, 220, 10));
  await page.waitForTimeout(PALM_GUARD_WAIT);
  // back to back: on CI software rendering one frame after the first undo can exceed 300 ms
  await touchTap(page, 2, 2, 0);
  expect(await count(page)).toBe(2);
});

test('pinch zooms around the fingers', async ({ page }) => {
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 70, x: 300, y: 300 });
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 71, x: 400, y: 300 });
  for (let i = 1; i <= 5; i++) {
    await pointer(page, 'pointermove', { pointerType: 'touch', pointerId: 70, x: 300 - i * 10, y: 300 });
    await pointer(page, 'pointermove', { pointerType: 'touch', pointerId: 71, x: 400 + i * 10, y: 300 });
  }
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 70, x: 250, y: 300 });
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 71, x: 450, y: 300 });
  expect((await view(page)).zoom).toBeCloseTo(2, 1);
});

test('committed strokes and the view survive a reload', async ({ page }) => {
  for (let i = 0; i < 3; i++) await drawPen(page, line(100, 100 + i * 50, 400, 110 + i * 50, 12));
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 80, x: 300, y: 300 });
  await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 81, x: 400, y: 300 });
  for (let i = 1; i <= 3; i++) {
    await pointer(page, 'pointermove', { pointerType: 'touch', pointerId: 80, x: 300 - i * 10, y: 300 });
    await pointer(page, 'pointermove', { pointerType: 'touch', pointerId: 81, x: 400 + i * 10, y: 300 });
  }
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 80, x: 270, y: 300 });
  await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 81, x: 430, y: 300 });
  const zoom = (await view(page)).zoom;
  await flush(page);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(200);
  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  expect(await count(page)).toBe(3);
  expect((await view(page)).zoom).toBeCloseTo(zoom, 3);
});

test('a single tap of the pen leaves a dot', async ({ page }) => {
  await drawPen(page, [{ x: 200, y: 200, p: 0.6 }]);
  expect(await count(page)).toBe(1);
});

test('the app opens offline after the first load', async ({ page, context }) => {
  // wait for the service worker to finish activating (an async predicate in waitForFunction would not wait)
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const sw = reg.active!;
    if (sw.state !== 'activated')
      await new Promise<void>((res) =>
        sw.addEventListener('statechange', () => sw.state === 'activated' && res()),
      );
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fountain' })).toBeVisible();
  expect(await count(page)).toBe(0);
  await context.setOffline(false);
});

test('a new build takes over without waiting for every window to close', async ({ request }) => {
  // iPadOS keeps Home Screen apps alive, so a waiting worker would never activate (it didn't)
  const sw = await (await request.get('sw.js')).text();
  expect(sw).toContain('skipWaiting()');
  expect(sw).toContain('clientsClaim()');
});

test('?debug=1 shows the build and the native event log, and ?debug=0 hides it', async ({ page }) => {
  await page.goto('?debug=1');
  await expect(page.locator('.event-log')).toContainText('Inkpad');
  await page.goto('?debug=0');
  await page.locator('[data-ready="true"]').waitFor();
  await expect(page.locator('.event-log')).toHaveCount(0);
});
