import { describe, expect, it, vi } from 'vitest';
import { TileCache, type CanvasFactory } from '../../src/canvas/tiles';

function fakeFactory(): CanvasFactory {
  return (w, h) => {
    const ctx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
    };
    return { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement;
  };
}

function target() {
  return {
    drawImage: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe('TileCache', () => {
  it('renders the visible tiles plus one screen of margin', () => {
    const draw = vi.fn();
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw,
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 100,
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    // visible page area [0,512]^2, margin one screen each side -> [-512,1024]^2 -> tiles -1..1 in x and y
    expect(tc.tileKeys().sort()).toEqual(
      ['-1,-1', '-1,0', '-1,1', '0,-1', '0,0', '0,1', '1,-1', '1,0', '1,1'].sort(),
    );
    expect(draw).toHaveBeenCalledTimes(9);
  });

  it('invalidate marks exactly the intersecting tiles dirty', () => {
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw: vi.fn(),
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 100,
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    tc.invalidate([500, 10, 530, 20]);
    expect(tc.dirtyKeys().sort()).toEqual(['0,0', '1,0']);
  });

  it('redraws dirty tiles on the next render', () => {
    const draw = vi.fn();
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw,
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 100,
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    draw.mockClear();
    tc.invalidate([10, 10, 20, 20]);
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    expect(draw).toHaveBeenCalledTimes(1);
    expect(tc.dirtyKeys()).toEqual([]);
  });

  it('evicts least recently rendered tiles over budget', () => {
    const tileBytes = 512 * 512 * 4;
    const tc = new TileCache({
      budgetBytes: tileBytes * 9,
      draw: vi.fn(),
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 100,
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    tc.render(target(), { x: 5120, y: 0, zoom: 1 }, { w: 512, h: 512 });
    const keys = tc.tileKeys();
    expect(keys).toHaveLength(9);
    expect(keys).not.toContain('0,0');
    expect(keys).toContain('10,0');
  });

  it('caps tile builds per frame and reports that more work remains', () => {
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw: vi.fn(),
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 4,
    });
    expect(tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 })).toBe(true);
    expect(tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 })).toBe(true);
    expect(tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 })).toBe(false);
  });

  it('builds visible tiles before margin tiles', () => {
    const built: string[] = [];
    const tc = new TileCache({
      budgetBytes: 1e9,
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 1,
      maxBuildsPerFrame: 1,
      draw: (_c, _ids, bbox) => built.push(`${bbox[0] / 512},${bbox[1] / 512}`),
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    expect(built).toEqual(['0,0']);
  });

  it('uses a power-of-two zoom bucket for the tile scale', () => {
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw: vi.fn(),
      query: () => new Set(),
      createCanvas: fakeFactory(),
      dpr: 2,
    });
    expect(tc.bucketFor(1)).toBe(1);
    expect(tc.bucketFor(1.3)).toBe(2);
    expect(tc.bucketFor(0.3)).toBe(0.5);
    expect(tc.bucketFor(8)).toBe(8);
  });
});

describe('TileCache memory', () => {
  it('frees the backing store of evicted tiles', () => {
    const made: HTMLCanvasElement[] = [];
    const base = fakeFactory();
    const tileBytes = 512 * 512 * 4;
    const tc = new TileCache({
      budgetBytes: tileBytes * 9,
      draw: vi.fn(),
      query: () => new Set(),
      dpr: 1,
      maxBuildsPerFrame: 100,
      createCanvas: (w, h) => {
        const c = base(w, h) as HTMLCanvasElement;
        made.push(c);
        return c;
      },
    });
    tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 });
    tc.render(target(), { x: 5120, y: 0, zoom: 1 }, { w: 512, h: 512 });
    expect(made.slice(0, 9).every((c) => c.width === 0)).toBe(true);
  });

  it('skips tiles whose canvas cannot get a context instead of throwing', () => {
    const tc = new TileCache({
      budgetBytes: 1e9,
      draw: vi.fn(),
      query: () => new Set(),
      dpr: 1,
      maxBuildsPerFrame: 100,
      createCanvas: (w, h) =>
        ({ width: w, height: h, getContext: () => null }) as unknown as HTMLCanvasElement,
    });
    expect(() => tc.render(target(), { x: 0, y: 0, zoom: 1 }, { w: 512, h: 512 })).not.toThrow();
    expect(tc.tileKeys()).toEqual([]);
  });
});
