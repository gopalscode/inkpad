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
  // the moved ink is painted where it now is (its outline is reused, not recomputed)
  expect((await inkPixel(page, 260, 300))[3]).toBeGreaterThan(0);
  expect((await inkPixel(page, 120, 200))[3]).toBe(0);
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

/** How many non-transparent pixels the live layer has in a CSS-px box. */
async function liveInk(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<number> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const k = c.width / c.getBoundingClientRect().width;
      const d = c.getContext('2d')!.getImageData(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
      return n;
    },
    { x0, y0, x1, y1 },
  );
}

test('laser ink shows, is never saved, and fades after the delay', async ({ page }) => {
  await hook(page, (h) => {
    h.setLaserDelay(1000);
    h.setTool('laser');
  });
  await drawPen(page, line(100, 300, 400, 300, 20));
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
  expect(await liveInk(page, 90, 280, 410, 320)).toBeGreaterThan(50);
  await page.waitForTimeout(1600); // 1 s delay + 400 ms fade
  expect(await liveInk(page, 90, 280, 410, 320)).toBe(0);
});

test('a hovering pencil shows where it will draw, then hides', async ({ page }) => {
  await hook(page, (h) => h.setInk('ballpoint', { size: 6 }));
  // A true hover: a pen move with no buttons pressed. Dispatch, render and read in one synchronous
  // step: the preview hides after 300 ms of quiet, and headless frames can be slower than that.
  const probe = () =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'pen',
          pointerId: 4,
          clientX: r.left + 300,
          clientY: r.top + 300,
          buttons: 0,
        }),
      );
      (window as unknown as { __inkpad: { renderNow(): void } }).__inkpad.renderNow();
      const k = el.width / r.width;
      const d = el.getContext('2d')!.getImageData(280 * k, 280 * k, 40 * k, 40 * k).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
      return n;
    });
  const frameMs = await page.evaluate(async () => {
    const t0 = performance.now();
    for (let i = 0; i < 3; i++) await new Promise((res) => requestAnimationFrame(res));
    return (performance.now() - t0) / 3;
  });
  console.log(`hover test: mean frame interval ${frameMs.toFixed(0)} ms`);
  const shown = await probe();
  expect(shown).toBeGreaterThan(0);
  await page.waitForTimeout(450);
  await hook(page, (h) => h.renderNow());
  expect(await liveInk(page, 280, 280, 320, 320)).toBe(0);
});

// ---- the tool tray, through the real UI ----------------------------------

const tray = (page: Page, name: string) =>
  page.locator('.toolbar').getByRole('button', { name, exact: true });
const popover = (page: Page) => page.locator('.popover');

test('tap a tool to take it, tap it again for its options', async ({ page }) => {
  await tray(page, 'Highlighter').click();
  expect(await hook(page, (h) => h.tool())).toBe('highlighter');
  await expect(popover(page)).toHaveCount(0);
  await tray(page, 'Highlighter').click();
  await expect(popover(page)).toBeVisible();
  await popover(page).getByRole('radio', { name: 'Width 5' }).click();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await drawPen(page, line(100, 300, 300, 300, 10));
  const s = (await hook(page, (h) => h.strokes())).at(-1)!;
  expect([s.tool, s.size]).toEqual(['highlighter', 32]);
});

test('eraser options switch it to whole strokes', async ({ page }) => {
  await drawPen(page, line(100, 200, 400, 200, 30));
  await tray(page, 'Eraser').click();
  await tray(page, 'Eraser').click();
  await popover(page).getByRole('radio', { name: 'Whole stroke' }).click();
  await page.mouse.click(900, 700); // a tap outside closes the panel
  await expect(popover(page)).toHaveCount(0);
  await drawPen(page, line(250, 150, 250, 250, 10));
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
});

test('a hex colour applies to the next stroke, lands in recents and survives a reload', async ({ page }) => {
  await tray(page, 'Fountain').click();
  await page.getByRole('button', { name: 'Colour' }).click();
  const hex = popover(page).getByRole('textbox', { name: 'Hex colour' });
  await hex.fill('zz');
  await hex.press('Enter');
  await expect(hex).toHaveAttribute('aria-invalid', 'true');
  await hex.fill('D14B3C');
  await hex.press('Enter');
  await expect(popover(page).locator('.swatch-row .swatch[data-color="#d14b3c"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await drawPen(page, line(100, 300, 300, 300, 10));
  expect((await hook(page, (h) => h.strokes())).at(-1)!.color).toBe('#d14b3c');

  await page.waitForTimeout(500); // settings save after 300 ms of quiet
  await flush(page);
  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Colour' }).click();
  await expect(popover(page).getByRole('textbox', { name: 'Hex colour' })).toHaveValue('#d14b3c');
  await expect(popover(page).locator('.swatch-row .swatch[data-color="#d14b3c"]')).toHaveCount(1);
});

test('the colour circle recolours a lasso selection in one undo step', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 20));
  await expect(page.getByRole('button', { name: 'Colour' })).toBeEnabled();
  await tray(page, 'Lasso').click();
  await expect(page.getByRole('button', { name: 'Colour' })).toBeDisabled();
  await drawPen(page, box(80, 170, 320, 230));
  await page.getByRole('button', { name: 'Colour' }).click();
  await popover(page).getByRole('button', { name: 'Green', exact: true }).click();
  expect((await hook(page, (h) => h.strokes()))[0]!.color).toBe('#2e8b57');
  // the circle shows the selection's own colour, not a stand-in
  await expect(page.locator('.tb-color .color-dot')).toHaveAttribute('style', /--c: #2e8b57/);
  await page.keyboard.press('Escape');
  await hook(page, (h) => h.undo());
  expect((await hook(page, (h) => h.strokes()))[0]!.color).toBe('#1d1b19');
});

test('keys switch tools and brackets change the size', async ({ page }) => {
  await page.keyboard.press('e');
  expect(await hook(page, (h) => h.tool())).toBe('eraser');
  await expect(page.getByRole('button', { name: 'Colour' })).toBeDisabled();
  await page.keyboard.press('h');
  expect(await hook(page, (h) => h.tool())).toBe('highlighter');
  await page.keyboard.press(']');
  await drawPen(page, line(100, 300, 300, 300, 10));
  expect((await hook(page, (h) => h.strokes())).at(-1)!.size).toBe(20); // 16 × 1.25
});

// ---- Pencil hold ring ------------------------------------------------------

const ring = (page: Page) => page.locator('.ring-backdrop');
const penAt = (page: Page, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
  pointer(page, type, { pointerType: 'pen', pointerId: 7, x, y });

test('hold the Pencil, slide to the highlighter and lift: it is taken and nothing is drawn', async ({
  page,
}) => {
  await penAt(page, 'pointerdown', 400, 400);
  await expect(ring(page)).toBeVisible(); // auto-waits past the 450 ms hold
  expect(await liveInk(page, 388, 388, 412, 412)).toBe(0); // the dot that started is gone
  await penAt(page, 'pointermove', 400, 440);
  await penAt(page, 'pointermove', 402, 476); // slot 4 sits at 6 o'clock
  await expect(ring(page).getByRole('menuitemradio', { name: 'Highlighter' })).toHaveAttribute(
    'data-hot',
    '',
  );
  await penAt(page, 'pointerup', 402, 476);
  await expect(ring(page)).toHaveCount(0);
  expect(await hook(page, (h) => h.tool())).toBe('highlighter');
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
});

test('lifting in the middle keeps the ring open, and the centre swaps back to the last tool', async ({
  page,
}) => {
  await hook(page, (h) => {
    h.setTool('fountain');
    h.setTool('eraser');
  });
  await penAt(page, 'pointerdown', 400, 400);
  await expect(ring(page)).toBeVisible();
  await penAt(page, 'pointerup', 400, 400);
  await expect(ring(page)).toBeVisible();
  await ring(page).getByRole('menuitem', { name: 'Back to Fountain' }).click();
  await expect(ring(page)).toHaveCount(0);
  expect(await hook(page, (h) => h.tool())).toBe('fountain');
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
});

test('a tap off the open ring closes it without drawing', async ({ page }) => {
  await penAt(page, 'pointerdown', 400, 400);
  await expect(ring(page)).toBeVisible();
  await penAt(page, 'pointerup', 400, 400);
  await page.mouse.click(800, 650);
  await expect(ring(page)).toHaveCount(0);
  expect(await hook(page, (h) => h.tool())).toBe('ballpoint');
  expect(await hook(page, (h) => h.strokeCount())).toBe(0);
});

test('pointing still with the laser never opens the ring', async ({ page }) => {
  await hook(page, (h) => h.setTool('laser'));
  await penAt(page, 'pointerdown', 400, 400);
  await page.waitForTimeout(700);
  await expect(ring(page)).toHaveCount(0);
  await penAt(page, 'pointerup', 400, 400);
});

test('dragging the hue strip over a selection recolours it once, as one undo step', async ({ page }) => {
  await drawPen(page, line(100, 200, 300, 200, 20));
  await tray(page, 'Lasso').click();
  await drawPen(page, box(80, 170, 320, 230));
  await page.getByRole('button', { name: 'Colour' }).click();
  const strip = popover(page).locator('.hue-strip');
  const b = (await strip.boundingBox())!;
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + 10, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + 10 + (i * (b.width - 20)) / 12, y);
  await page.mouse.up();
  const after = (await hook(page, (h) => h.strokes()))[0]!.color;
  expect(after).not.toBe('#1d1b19');
  await hook(page, (h) => h.undo());
  expect((await hook(page, (h) => h.strokes()))[0]!.color).toBe('#1d1b19');
});

test('a tool change saves at once when the app is put away', async ({ page }) => {
  await page.evaluate(() => {
    const h = (window as unknown as { __inkpad: Hook }).__inkpad;
    h.setTool('eraser');
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  await flush(page);
  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  expect(await hook(page, (h) => h.tool())).toBe('eraser');
});

test('the colour circle follows a theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const dot = page.locator('.tb-color .color-dot');
  await expect(dot).toHaveAttribute('style', /--c: #1d1b19/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(dot).toHaveAttribute('style', /--c: #ebe6dc/);
});
