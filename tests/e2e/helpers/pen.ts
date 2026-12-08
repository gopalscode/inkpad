import type { Page } from '@playwright/test';

export interface PenPoint {
  x: number;
  y: number;
  p?: number;
}

/** Dispatch a full pen stroke (down, moves, up) on the live canvas, in CSS px relative to the canvas. */
export async function drawPen(page: Page, points: PenPoint[], pointerId = 2): Promise<void> {
  await page.evaluate(
    ({ points, pointerId }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      const fire = (type: string, pt: { x: number; y: number; p?: number }, buttons: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: 'pen',
            pointerId,
            isPrimary: true,
            clientX: r.left + pt.x,
            clientY: r.top + pt.y,
            pressure: pt.p ?? 0.5,
            buttons,
          }),
        );
      fire('pointerdown', points[0]!, 1);
      for (const pt of points.slice(1)) fire('pointermove', pt, 1);
      fire('pointerup', points.at(-1)!, 0);
    },
    { points, pointerId },
  );
}

/** Low-level single pointer event, for interleaving pen and touch. */
export async function pointer(
  page: Page,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: { pointerType: 'pen' | 'touch'; pointerId: number; x: number; y: number; p?: number },
): Promise<void> {
  await page.evaluate(
    ({ type, init }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: init.pointerType,
          pointerId: init.pointerId,
          clientX: r.left + init.x,
          clientY: r.top + init.y,
          pressure: init.p ?? 0.5,
          buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        }),
      );
    },
    { type, init },
  );
}

/** n fingers down then up quickly at distinct spots. */
export async function touchTap(page: Page, n: number): Promise<void> {
  for (let i = 0; i < n; i++)
    await pointer(page, 'pointerdown', { pointerType: 'touch', pointerId: 100 + i, x: 300 + i * 60, y: 300 });
  for (let i = 0; i < n; i++)
    await pointer(page, 'pointerup', { pointerType: 'touch', pointerId: 100 + i, x: 300 + i * 60, y: 300 });
}

export function line(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  n: number,
  p: (f: number) => number = () => 0.5,
): PenPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const f = i / (n - 1);
    return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, p: p(f) };
  });
}

type Hook = {
  strokeCount(): number;
  strokes(): { id: string; pen: string; points: number[] }[];
  outline(id: string): number[][] | null;
  view(): { x: number; y: number; zoom: number };
  flush(): Promise<void>;
  setPen(p: string): void;
};

export const count = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.strokeCount());
export const flush = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.flush());
export const view = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.view());
export type { Hook };
