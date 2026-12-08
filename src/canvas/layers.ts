export interface Layers {
  bg: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  live: HTMLCanvasElement;
  inkCtx: CanvasRenderingContext2D;
  liveCtx: CanvasRenderingContext2D;
  bgCtx: CanvasRenderingContext2D;
  dpr: number;
  size: { w: number; h: number };
  /** Re-measure the host and resize all canvases to device pixels. Returns true if the size changed. */
  resize(): boolean;
}

export function createLayers(host: HTMLElement): Layers {
  const make = (name: string) => {
    const c = document.createElement('canvas');
    c.dataset.layer = name;
    host.appendChild(c);
    return c;
  };
  const bg = make('bg');
  const ink = make('ink');
  const live = make('live');
  const bgCtx = bg.getContext('2d')!;
  const inkCtx = ink.getContext('2d')!;
  const liveCtx = live.getContext('2d', { desynchronized: true })!;

  const layers: Layers = {
    bg,
    ink,
    live,
    bgCtx,
    inkCtx,
    liveCtx,
    dpr: Math.min(window.devicePixelRatio || 1, 3),
    size: { w: 0, h: 0 },
    resize() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (w === layers.size.w && h === layers.size.h && dpr === layers.dpr) return false;
      layers.size = { w, h };
      layers.dpr = dpr;
      for (const c of [bg, ink, live]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      return true;
    },
  };
  layers.resize();
  return layers;
}
