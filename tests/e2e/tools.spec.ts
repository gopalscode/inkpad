import { expect, test, type Page } from '@playwright/test';
import { drawPen, flush, line, pointer, type Hook } from './helpers/pen';

const hook = <T>(page: Page, fn: (h: Hook) => T) =>
  page.evaluate(`(${fn.toString()})(window.__inkpad)`) as Promise<Awaited<T>>;

async function open(page: Page) {
  await page.goto('./?e2e=1');
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
}

/** RGBA of the committed-ink layer at a CSS-px point of the stage. */
async function inkPixel(page: Page, x: number, y: number): Promise<number[]> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(
    ({ x, y }) => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="ink"]')!;
      const k = c.width / c.getBoundingClientRect().width;
      return Array.from(c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data);
    },
    { x, y },
  );
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('a highlighter stroke lies beneath pen ink drawn before it', async ({ page }) => {
  await hook(page, (h) => {
    h.setTool('mono');
    h.setInk('mono', { size: 8, color: '#1d1b19' });
    h.setInk('highlighter', { size: 24, color: '#f2c94c', opacity: 0.35 });
  });
  await drawPen(page, line(100, 200, 300, 200, 20));
  await hook(page, (h) => h.setTool('highlighter'));
  await drawPen(page, line(200, 120, 200, 320, 20));

  const strokes = await hook(page, (h) => h.strokes());
  expect(strokes.map((s) => s.tool)).toEqual(['pen', 'highlighter']);
  expect(strokes[1]!.opacity).toBeCloseTo(0.35);

  const crossing = await inkPixel(page, 200, 200);
  expect(crossing[0]).toBeLessThan(60); // pen ink on top; a highlighter above would tint it
  const highlightOnly = await inkPixel(page, 200, 290);
  expect(highlightOnly[3]).toBeGreaterThan(0);
  expect(highlightOnly[0]! - highlightOnly[2]!).toBeGreaterThan(20); // yellow-ish
});

test('holding the highlighter still straightens the line', async ({ page }) => {
  await hook(page, (h) => h.setTool('highlighter'));
  const pen = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
    pointer(page, type, { pointerType: 'pen', pointerId: 5, x, y });
  await pen('pointerdown', 100, 400);
  for (const [x, y] of [
    [150, 410],
    [200, 395],
    [250, 412],
    [300, 400],
  ] as const)
    await pen('pointermove', x, y);
  await page.waitForTimeout(600);
  await pen('pointerup', 300, 400);
  const s = (await hook(page, (h) => h.strokes())).at(-1)!;
  expect(s.tool).toBe('highlighter');
  expect(s.points.length).toBe(8); // two points: a straight line
});

test('the selected tool and its settings survive a reload', async ({ page }) => {
  await hook(page, (h) => {
    h.setTool('highlighter');
    h.setInk('highlighter', { color: '#2e8b57', size: 24 });
  });
  await page.waitForTimeout(500); // settings save after 300 ms of quiet
  await flush(page);
  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  expect(await hook(page, (h) => h.tool())).toBe('highlighter');
  await drawPen(page, line(100, 500, 300, 500, 10));
  const s = (await hook(page, (h) => h.strokes())).at(-1)!;
  expect(s.color).toBe('#2e8b57');
});
