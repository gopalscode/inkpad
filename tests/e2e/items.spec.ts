import { expect, test, type Page } from '@playwright/test';
import { drawPen, flush, line, type Hook } from './helpers/pen';

const hook = <T>(page: Page, fn: (h: Hook) => T) =>
  page.evaluate(`(${fn.toString()})(window.__inkpad)`) as Promise<Awaited<T>>;

async function open(page: Page) {
  await page.goto('./?e2e=1');
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
}

/** Alpha of the committed-ink layer at a CSS-px point of the stage, after a synchronous render. */
async function inkAlpha(page: Page, x: number, y: number): Promise<number> {
  await hook(page, (h) => h.renderNow());
  return page.evaluate(
    ({ x, y }) => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="ink"]')!;
      const k = c.width / c.getBoundingClientRect().width;
      return c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data[3]!;
    },
    { x, y },
  );
}

const box = (x0: number, y0: number, x1: number, y1: number) => [
  ...line(x0, y0, x1, y0, 8),
  ...line(x1, y0, x1, y1, 8),
  ...line(x1, y1, x0, y1, 8),
  ...line(x0, y1, x0, y0, 8),
];
const itemX = (page: Page) => hook(page, (h) => h.items()[0]!.transform[4]);

test('a box item is painted, lassoed, dragged, kept across a reload, and undone', async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    (window as unknown as { __inkpad: Hook }).__inkpad.addItem({
      id: 'box1',
      pageId: '',
      kind: 'shape',
      w: 100,
      h: 50,
      transform: [1, 0, 0, 1, 150, 150],
      bbox: [0, 0, 0, 0],
      z: 0,
      createdAt: 0,
      data: { shape: 'rect', color: '#1c1c1e', width: 3, fill: 'none' },
    }),
  );
  expect(await inkAlpha(page, 150, 175)).toBeGreaterThan(0); // its left edge
  expect(await inkAlpha(page, 200, 175)).toBe(0); // an empty middle

  await hook(page, (h) => h.setTool('lasso'));
  await drawPen(page, box(120, 120, 280, 230));
  expect(await hook(page, (h) => h.selectionCount())).toBe(1);
  await drawPen(page, line(200, 175, 260, 275, 12)); // drag from inside the selection
  expect(await itemX(page)).toBeCloseTo(210, 0);
  expect(await inkAlpha(page, 210, 275)).toBeGreaterThan(0);
  expect(await inkAlpha(page, 150, 175)).toBe(0);

  await flush(page);
  await open(page);
  expect(await itemX(page)).toBeCloseTo(210, 0);
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
  await hook(page, (h) => h.undo());
  expect(await itemX(page)).toBeCloseTo(150, 0);
});
