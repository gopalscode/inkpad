import { expect, test, type Page } from '@playwright/test';
import type { Hook } from './helpers/pen';

const hook = <T>(page: Page, fn: (h: Hook) => T) =>
  page.evaluate(`(${fn.toString()})(window.__inkpad)`) as Promise<Awaited<T>>;

/** Alpha of the paper layer at CSS px (x, y), after rendering now. */
async function paperAlpha(page: Page, x: number, y: number): Promise<number> {
  await hook(page, (h) => h.renderNow());
  return page.evaluate(
    ({ x, y }) => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="bg"]')!;
      const k = c.width / c.getBoundingClientRect().width;
      return c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data[3]!;
    },
    { x, y },
  );
}

test('ruled paper is chosen from the paper menu, draws rules, and stays after a reload', async ({ page }) => {
  await page.goto('./?e2e=1');
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Paper' }).click();
  await page.locator('.popover').getByRole('radio', { name: 'Ruled' }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200); // the page write is best effort and async

  await page.reload();
  await expect(page.locator('#app[data-ready="true"]')).toBeVisible();
  // the view may have moved; find the first rule by scanning a column of the paper layer
  const column = await page.evaluate(async () => {
    (window as unknown as { __inkpad: Hook }).__inkpad.renderNow();
    const c = document.querySelector<HTMLCanvasElement>('canvas[data-layer="bg"]')!;
    const d = c.getContext('2d')!.getImageData(Math.round(c.width / 2), 0, 1, c.height).data;
    const ys: number[] = [];
    for (let y = 0; y < c.height; y++) if (d[y * 4 + 3]! > 0) ys.push(y);
    return { ys, k: c.width / c.getBoundingClientRect().width };
  });
  expect(column.ys.length).toBeGreaterThan(4); // horizontal rules cross the column
  const ruleY = column.ys[0]! / column.k;
  const midX = (await page.locator('canvas[data-layer="bg"]').boundingBox())!.width / 2;
  expect(await paperAlpha(page, midX, ruleY)).toBeGreaterThan(0);
  expect(await paperAlpha(page, midX, ruleY + 14)).toBe(0); // between rules (32 px apart at 100%)
  await page.getByRole('button', { name: 'Paper' }).click();
  await expect(page.locator('.popover').getByRole('radio', { name: 'Ruled' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});
