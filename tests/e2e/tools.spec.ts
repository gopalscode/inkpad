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

test('the whole-stroke eraser removes only the strokes it touches', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 10));
  await drawPen(page, line(100, 300, 300, 300, 10));
  await hook(page, (h) => {
    h.setTool('eraser');
    h.setEraser({ mode: 'stroke' });
  });
  await drawPen(page, line(200, 150, 200, 240, 10));
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
});

test('the partial eraser cuts a stroke in two and one undo puts it back', async ({ page }) => {
  await drawPen(page, line(100, 200, 400, 200, 30));
  await hook(page, (h) => {
    h.setTool('eraser');
    h.setEraser({ mode: 'partial', size: 16 });
  });
  await drawPen(page, line(250, 150, 250, 250, 10));
  expect(await hook(page, (h) => h.strokeCount())).toBe(2);
  await hook(page, (h) => h.undo());
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
  const s = (await hook(page, (h) => h.strokes()))[0]!;
  expect(s.points.length).toBe(30 * 4); // the original, uncut
});

test('with "return to previous tool" on, the eraser hands back the pen after one use', async ({ page }) => {
  await hook(page, (h) => {
    h.setTool('fountain');
    h.setTool('eraser');
    h.setEraser({ switchBack: true });
  });
  await drawPen(page, line(100, 100, 120, 100, 3));
  expect(await hook(page, (h) => h.tool())).toBe('fountain');
});

const box = (x0: number, y0: number, x1: number, y1: number) => [
  ...line(x0, y0, x1, y0, 8),
  ...line(x1, y0, x1, y1, 8),
  ...line(x1, y1, x0, y1, 8),
  ...line(x0, y1, x0, y0, 8),
];
const firstX = (page: Page) => hook(page, (h) => h.strokes()[0]!.points[0]);

test('lasso a stroke, drag it, and one undo puts it back', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 20));
  await hook(page, (h) => h.setTool('lasso'));
  await drawPen(page, box(80, 170, 320, 230));
  expect(await hook(page, (h) => h.selectionCount())).toBe(1);
  await expect(page.locator('.sel-bar')).toBeVisible();

  const x0 = await firstX(page);
  await drawPen(page, line(200, 200, 260, 300, 12)); // drag from inside the selection
  expect((await firstX(page))! - x0!).toBeCloseTo(60, 0);
  await hook(page, (h) => h.undo());
  expect(await firstX(page)).toBeCloseTo(x0!, 1);
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
});

test('rectangle lasso, then Delete from the menu, and undo brings it back', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 20));
  await drawPen(page, line(100, 400, 300, 400, 20));
  await hook(page, (h) => {
    h.setTool('lasso');
    h.setLasso('rect');
  });
  await drawPen(page, line(80, 170, 320, 230, 6));
  expect(await hook(page, (h) => h.selectionCount())).toBe(1);
  await page.locator('.sel-bar').getByRole('button', { name: 'Delete' }).click();
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
  await expect(page.locator('.sel-bar')).toBeHidden();
  await hook(page, (h) => h.undo());
  expect(await hook(page, (h) => h.strokeCount())).toBe(2);
});

test('duplicate, and copy then paste where the lasso taps', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 20));
  await hook(page, (h) => h.setTool('lasso'));
  await drawPen(page, box(80, 170, 320, 230));
  await page.locator('.sel-bar').getByRole('button', { name: 'Duplicate' }).click();
  expect(await hook(page, (h) => h.strokeCount())).toBe(2);
  await page.locator('.sel-bar').getByRole('button', { name: 'Copy' }).click();
  await drawPen(page, [{ x: 500, y: 500 }]); // tap empty page with the lasso
  await page.locator('.sel-bar').getByRole('button', { name: 'Paste' }).click();
  expect(await hook(page, (h) => h.strokeCount())).toBe(3);
  const pasted = (await hook(page, (h) => h.strokes())).at(-1)!;
  const xs = pasted.points.filter((_, i) => i % 4 === 0);
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeGreaterThan(300); // centred near the tap
});
