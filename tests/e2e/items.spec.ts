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

/** Whether any committed ink lies in a CSS-px rectangle of the stage. */
async function inkIn(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<boolean> {
  await hook(page, (h) => h.renderNow());
  return page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="ink"]')!;
      const k = c.width / c.getBoundingClientRect().width;
      const d = c.getContext('2d')!.getImageData(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k).data;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) return true;
      return false;
    },
    { x0, y0, x1, y1 },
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

/** A quick one-finger tap at a canvas point. */
async function fingerTap(page: Page, x: number, y: number) {
  await page.evaluate(
    ({ x, y }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      const ev = (type: string, buttons: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: 'touch',
          pointerId: 11,
          isPrimary: true,
          clientX: r.left + x,
          clientY: r.top + y,
          width: 20,
          height: 20,
          buttons,
        });
      el.dispatchEvent(ev('pointerdown', 1));
      el.dispatchEvent(ev('pointerup', 0));
    },
    { x, y },
  );
}

type Data = { data: { text?: string; cells?: string[][] } };

test('Insert, Text: tap, type, put the keyboard away, and it is saved', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await fingerTap(page, 200, 300);
  const box = page.getByRole('textbox', { name: 'Text' });
  await expect(box).toBeFocused();
  await page.keyboard.type('Two pointers');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  const items = await hook(page, (h) => h.items());
  expect(items).toHaveLength(1);
  expect((items[0] as unknown as Data).data.text).toBe('Two pointers');
  expect(await inkIn(page, 200, 290, 300, 310)).toBe(true); // painted on the canvas

  await flush(page);
  await open(page);
  expect(((await hook(page, (h) => h.items()))[0] as unknown as Data).data.text).toBe('Two pointers');
  // a tap on it opens it again with its text
  await fingerTap(page, 210, 300);
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Two pointers');
});

test('a Pencil press on the page while typing puts the text box away and keeps its text', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await fingerTap(page, 200, 300);
  const box = page.getByRole('textbox', { name: 'Text' });
  await page.keyboard.type('Sliding window');
  await drawPen(page, line(500, 500, 600, 520, 10));
  await expect(box).toBeHidden();
  const items = await hook(page, (h) => h.items());
  expect((items[0] as unknown as Data).data.text).toBe('Sliding window');
});

test('undo while typing puts the box away first, and redo brings the text back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await fingerTap(page, 200, 300);
  const box = page.getByRole('textbox', { name: 'Text' });
  await page.keyboard.type('abc');
  await page.waitForTimeout(700); // saved after the typing pause
  await hook(page, (h) => h.undo());
  await expect(box).toBeHidden();
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
  await page.locator('.tb-btn[aria-label="Redo"]').click();
  const items = await hook(page, (h) => h.items());
  expect((items[0] as unknown as Data).data.text).toBe('abc');
});

test('a new text box left empty adds nothing', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await fingerTap(page, 200, 300);
  await page.keyboard.press('Escape');
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
  expect(
    await page.evaluate(() => document.querySelector('.tb-btn[aria-label="Undo"]')!.hasAttribute('disabled')),
  ).toBe(true);
});

test('a 2 × 2 table: type into a cell, put the app away at once, and the cell keeps it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Fewer rows' }).click();
  await page.getByRole('button', { name: 'Fewer columns' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await fingerTap(page, 200, 300);
  const table = (await hook(page, (h) => h.items()))[0] as unknown as {
    data: { rows: number[]; cols: number[]; cells: string[][] };
  };
  expect(table.data.cells).toEqual([
    ['', ''],
    ['', ''],
  ]);
  // the middle of cell (1, 1)
  const [c0, r0] = [table.data.cols[0]!, table.data.rows[0]!];
  await fingerTap(page, 200 + c0 + 20, 300 + r0 + 10);
  await expect(page.getByRole('textbox', { name: 'Table cell' })).toBeFocused();
  await page.keyboard.type('mid');
  // put away well inside the 500 ms pause that would otherwise save it
  await page.evaluate(async () => {
    dispatchEvent(new Event('pagehide'));
    await (window as unknown as { __inkpad: { flush(): Promise<void> } }).__inkpad.flush();
  });
  await open(page);
  const cells = ((await hook(page, (h) => h.items()))[0] as unknown as Data).data.cells;
  expect(cells).toEqual([
    ['', ''],
    ['', 'mid'],
  ]);
});

test('a selected table grows a row and a column from its menu, one undo each', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await fingerTap(page, 200, 300); // placed and selected
  const bar = page.locator('.sel-bar');
  await bar.getByRole('button', { name: 'Add row' }).click();
  await bar.getByRole('button', { name: 'Add column' }).click();
  const size = async () => {
    const t = (await hook(page, (h) => h.items()))[0] as unknown as Data;
    return [t.data.cells!.length, t.data.cells![0]!.length];
  };
  expect(await size()).toEqual([4, 4]);
  await hook(page, (h) => h.undo());
  expect(await size()).toEqual([4, 3]);
});

test('Tab moves to the next cell, keeping what was typed in each', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await fingerTap(page, 200, 300);
  await fingerTap(page, 210, 310); // cell (0, 0)
  await page.keyboard.type('Approach');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Time');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Space');
  await page.keyboard.press('Escape');
  const cells = ((await hook(page, (h) => h.items()))[0] as unknown as Data).data.cells!;
  expect(cells[0]).toEqual(['Approach', 'Time', 'Space']);
});

test('a wobbly pen line along the ruler lies exactly on its edge', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Ruler' }).click();
  const r = (await hook(page, (h) => h.ruler()))!;
  expect(r.angle).toBe(0);
  const edge = r.y - r.width / 2; // the top edge, at zoom 1 page units are canvas px
  const wobbly = Array.from({ length: 30 }, (_, i) => ({
    x: r.x - 200 + i * 14,
    y: edge - 6 + Math.sin(i) * 5,
  }));
  await drawPen(page, wobbly);
  const pts = (await hook(page, (h) => h.strokes()))[0]!.points;
  for (let i = 1; i < pts.length; i += 4) expect(Math.abs(pts[i]! - edge)).toBeLessThan(0.5);
  // the same line drawn far from the ruler keeps its wobble
  await drawPen(
    page,
    wobbly.map((p) => ({ x: p.x, y: p.y + 200 })),
  );
  const free = (await hook(page, (h) => h.strokes()))[1]!.points;
  const ys = free.filter((_, i) => i % 4 === 1);
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(5);
});

test('two fingers on the ruler turn it instead of the page', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Ruler' }).click();
  const r = (await hook(page, (h) => h.ruler()))!;
  const view0 = await hook(page, (h) => h.view());
  await page.evaluate(
    ({ r }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const b = el.getBoundingClientRect();
      const ev = (type: string, id: number, x: number, y: number, buttons: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: 'touch',
            pointerId: id,
            clientX: b.left + x,
            clientY: b.top + y,
            width: 20,
            height: 20,
            buttons,
          }),
        );
      // fingers 100 apart along the ruler, turned 30° in steps about their middle
      ev('pointerdown', 21, r.x - 100, r.y, 1);
      ev('pointerdown', 22, r.x + 100, r.y, 1);
      for (let k = 1; k <= 10; k++) {
        const a = ((30 * k) / 10) * (Math.PI / 180);
        ev('pointermove', 21, r.x - Math.cos(a) * 100, r.y - Math.sin(a) * 100, 1);
        ev('pointermove', 22, r.x + Math.cos(a) * 100, r.y + Math.sin(a) * 100, 1);
      }
      ev('pointerup', 21, r.x, r.y, 0);
      ev('pointerup', 22, r.x, r.y, 0);
    },
    { r },
  );
  const turned = (await hook(page, (h) => h.ruler()))!;
  expect((turned.angle * 180) / Math.PI).toBeCloseTo(30, 0);
  expect(await hook(page, (h) => h.view())).toEqual(view0);
});

test('Diagrams, Array of 5: one tap places 5 cells and 5 indices as one group, one undo takes it away', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Diagrams' }).click();
  await page.getByRole('button', { name: 'Array', exact: true }).click();
  await page.getByRole('button', { name: 'Fewer: Length' }).click(); // 6 → 5
  await page.getByRole('button', { name: 'Place array' }).click();
  await fingerTap(page, 400, 300);
  const items = (await hook(page, (h) => h.items())) as unknown as { kind: string; group?: string }[];
  expect(items.filter((i) => i.kind === 'shape')).toHaveLength(5);
  expect(items.filter((i) => i.kind === 'text')).toHaveLength(5);
  expect(new Set(items.map((i) => i.group)).size).toBe(1);
  expect(await hook(page, (h) => h.selectionCount())).toBe(10);
  await hook(page, (h) => h.undo());
  expect(await hook(page, (h) => h.items())).toHaveLength(0);
});

test('lassoing one cell of a diagram selects all of it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Diagrams' }).click();
  await page.getByRole('button', { name: 'Stack', exact: true }).click();
  await page.getByRole('button', { name: 'Place stack' }).click();
  await fingerTap(page, 400, 300);
  const all = (await hook(page, (h) => h.items())).length;
  await page.keyboard.press('l'); // lasso, which also clears the selection on the next press
  await drawPen(page, [{ x: 20, y: 20 }]); // tap away to clear
  // a stack of 4 centred at (400, 300) is 160 × 144: its top slot spans x 384..480, y 228..264
  await drawPen(page, box(378, 220, 488, 270));
  expect(await hook(page, (h) => h.selectionCount())).toBe(all);
});

test('the shape fill and recent diagrams are remembered across a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('radio', { name: 'Tint' }).click();
  await page.getByRole('button', { name: 'Diagrams' }).click();
  await page.getByRole('button', { name: 'Venn, two sets' }).click();
  await page.waitForTimeout(400); // tool settings save after they settle
  await open(page);
  await page.getByRole('button', { name: 'Insert' }).click();
  await expect(page.getByRole('radio', { name: 'Tint' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Diagrams' }).click();
  await expect(page.locator('.stamp-picker .opt-label').first()).toHaveText('Recent');
});
