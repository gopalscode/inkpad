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

/**
 * A pen stroke and then, in the same page call, an n-finger tap: the tap lands within a few ms of
 * the pen lifting no matter how slow the runner is.
 */
export async function penThenTouchTap(page: Page, points: PenPoint[], n: number): Promise<void> {
  await page.evaluate(
    ({ points, n }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      const fire = (type: string, pointerType: string, pointerId: number, x: number, y: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType,
            pointerId,
            clientX: r.left + x,
            clientY: r.top + y,
            pressure: 0.5,
            width: pointerType === 'touch' ? 10 : 1,
            height: pointerType === 'touch' ? 10 : 1,
            buttons: type === 'pointerup' ? 0 : 1,
          }),
        );
      fire('pointerdown', 'pen', 2, points[0]!.x, points[0]!.y);
      for (const pt of points.slice(1)) fire('pointermove', 'pen', 2, pt.x, pt.y);
      fire('pointerup', 'pen', 2, points.at(-1)!.x, points.at(-1)!.y);
      for (let i = 0; i < n; i++) fire('pointerdown', 'touch', 100 + i, 300 + i * 60, 300);
      for (let i = 0; i < n; i++) fire('pointerup', 'touch', 100 + i, 300 + i * 60, 300);
    },
    { points, n },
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

/**
 * n fingers down then up at distinct spots, `times` times with `gapMs` between taps. Each tap is
 * dispatched inside one page call: separate round trips can exceed the 250 ms tap window on slow CI.
 */
export async function touchTap(page: Page, n: number, times = 1, gapMs = 80): Promise<void> {
  await page.evaluate(
    async ({ n, times, gapMs }) => {
      const el = document.querySelector<HTMLCanvasElement>('canvas[data-layer="live"]')!;
      const r = el.getBoundingClientRect();
      const fire = (type: string, i: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: 'touch',
            pointerId: 100 + i,
            clientX: r.left + 300 + i * 60,
            clientY: r.top + 300,
            pressure: 0.5,
            width: 10,
            height: 10,
            buttons: type === 'pointerdown' ? 1 : 0,
          }),
        );
      for (let k = 0; k < times; k++) {
        // gapMs 0 keeps taps in one task, so no animation frame can run between them
        if (k > 0 && gapMs > 0) await new Promise((res) => setTimeout(res, gapMs));
        for (let i = 0; i < n; i++) fire('pointerdown', i);
        for (let i = 0; i < n; i++) fire('pointerup', i);
      }
    },
    { n, times, gapMs },
  );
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
  strokes(): {
    id: string;
    tool: string;
    pen: string;
    color: string;
    size: number;
    opacity: number;
    z: number;
    points: number[];
  }[];
  outline(id: string): number[][] | null;
  view(): { x: number; y: number; zoom: number };
  flush(): Promise<void>;
  setPen(p: string): void;
  setTool(t: string): void;
  tool(): string;
  setEraser(patch: { mode?: 'stroke' | 'partial'; size?: number; switchBack?: boolean }): void;
  undo(): void;
  selectionCount(): number;
  setLasso(mode: 'free' | 'rect'): void;
  setLaserDelay(ms: number): void;
  renderNow(): void;
  setInk(t: string, patch: { color?: string; size?: number; opacity?: number }): void;
  items(): { id: string; kind: string; w: number; h: number; transform: number[]; z: number }[];
  addItem(item: unknown): void;
  ruler(): { x: number; y: number; angle: number; length: number; width: number } | null;
};

export const count = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.strokeCount());
export const flush = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.flush());
export const view = (page: Page) =>
  page.evaluate(() => (window as unknown as { __inkpad: Hook }).__inkpad.view());
export type { Hook };
