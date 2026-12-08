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

test('Insert, Shape, Ellipse: a pen drag draws it, undo takes it away, and a solid fill paints inside', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Ellipse' }).click();
  await expect(page.getByRole('button', { name: 'Insert' })).toHaveAttribute('aria-pressed', 'true');
  await drawPen(page, line(100, 100, 300, 200, 12));
  const items = await hook(page, (h) => h.items());
  expect(items).toHaveLength(1);
  expect(items[0]!.kind).toBe('shape');
  expect(items[0]!.w).toBeCloseTo(200, 0);
  expect(items[0]!.h).toBeCloseTo(100, 0);
  expect(await hook(page, (h) => h.strokeCount())).toBe(0); // placing draws no ink
  await expect(page.getByRole('button', { name: 'Insert' })).toHaveAttribute('aria-pressed', 'false');
  expect(await inkAlpha(page, 200, 150)).toBe(0); // unfilled: the middle is paper
  await hook(page, (h) => h.undo());
  expect(await hook(page, (h) => h.items())).toHaveLength(0);

  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('radio', { name: 'Solid' }).click();
  await page.getByRole('button', { name: 'Ellipse' }).click();
  await drawPen(page, line(100, 300, 300, 400, 12));
  expect(await inkAlpha(page, 200, 350)).toBeGreaterThan(0);
});

test('Esc puts the armed shape away, and the next press draws ink again', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.keyboard.press('Escape');
  await drawPen(page, line(100, 300, 300, 300, 12));
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
});

test('an item added, moved, recoloured and deleted replays the same after a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await drawPen(page, line(100, 300, 200, 360, 8)); // placed and selected
  await drawPen(page, line(150, 330, 190, 350, 8)); // dragged by 40, 20
  await page.getByRole('button', { name: 'Colour' }).click();
  await page.locator('.swatch').nth(3).click();
  const color = await hook(page, (h) => (h.items()[0] as unknown as { data: { color: string } }).data.color);
  await page.keyboard.press('Escape');
  await page.locator('.sel-bar').getByRole('button', { name: 'Delete' }).click();
  expect(await hook(page, (h) => h.items())).toHaveLength(0);

  await flush(page);
  await open(page);
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
  await hook(page, (h) => h.undo()); // back: recoloured, moved
  const back = (await hook(page, (h) => h.items()))[0] as unknown as {
    transform: number[];
    data: { color: string };
  };
  expect(back.data.color).toBe(color);
  expect(back.transform[4]).toBeCloseTo(140, 0);
  await hook(page, (h) => h.undo()); // colour off
  await hook(page, (h) => h.undo()); // move off
  expect((await hook(page, (h) => h.items()))[0]!.transform[4]).toBeCloseTo(100, 0);
  await hook(page, (h) => h.undo()); // gone
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
});

/** A pen stroke through the points that rests at the last one for restMs before lifting. */
async function drawAndRest(page: Page, points: { x: number; y: number }[], restMs: number) {
  await page.evaluate(
    async ({ points, restMs }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      const fire = (type: string, pt: { x: number; y: number }, buttons: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: 'pen',
            pointerId: 2,
            isPrimary: true,
            clientX: r.left + pt.x,
            clientY: r.top + pt.y,
            pressure: 0.5,
            buttons,
          }),
        );
      fire('pointerdown', points[0]!, 1);
      for (const pt of points.slice(1)) fire('pointermove', pt, 1);
      await new Promise((done) => setTimeout(done, restMs));
      fire('pointerup', points.at(-1)!, 0);
    },
    { points, restMs },
  );
}

/** A slightly wobbly hand-drawn circle that closes on itself. */
const roughCircle = (cx: number, cy: number, r: number) =>
  Array.from({ length: 61 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2;
    const wobble = 1 + 0.03 * Math.sin(a * 5);
    return { x: cx + Math.cos(a) * r * wobble, y: cy + Math.sin(a) * r * wobble };
  });

test('a rough circle held still for a moment becomes a clean ellipse, not ink', async ({ page }) => {
  await open(page);
  await drawAndRest(page, roughCircle(300, 350, 80), 600);
  const items = await hook(page, (h) => h.items());
  expect(items).toHaveLength(1);
  expect((items[0] as unknown as { data: { shape: string } }).data.shape).toBe('ellipse');
  expect(items[0]!.w).toBeCloseTo(160, -1);
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
  await hook(page, (h) => h.undo());
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
});

test('the same circle lifted at once stays ink', async ({ page }) => {
  await open(page);
  await drawAndRest(page, roughCircle(300, 350, 80), 0);
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
  expect(await hook(page, (h) => h.strokeCount())).toBe(1);
});
