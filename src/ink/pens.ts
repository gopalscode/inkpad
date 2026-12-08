import type { StrokeOptions } from 'perfect-freehand';
import type { PenKind } from '../model/types';

export interface PenPreset {
  label: string;
  sizes: [number, number, number, number, number];
  thinning: number;
  smoothing: number;
  streamline: number;
  taperStart: number;
  taperEnd: number;
  usePressure: boolean;
  /** 0..1: how much a low Pencil altitude (more tilt) widens/narrows the line. */
  tilt: number;
}

export const PEN_PRESETS: Record<PenKind, PenPreset> = {
  ballpoint: {
    label: 'Ballpoint',
    sizes: [1.5, 2, 3, 4.5, 6],
    thinning: 0.15,
    smoothing: 0.5,
    streamline: 0.45,
    taperStart: 0,
    taperEnd: 0,
    usePressure: true,
    tilt: 0,
  },
  fountain: {
    label: 'Fountain',
    sizes: [2, 3, 4.5, 6, 8],
    thinning: 0.75,
    smoothing: 0.55,
    streamline: 0.5,
    taperStart: 0,
    taperEnd: 0,
    usePressure: true,
    tilt: 0.35,
  },
  brush: {
    label: 'Brush',
    sizes: [3, 5, 8, 12, 18],
    thinning: 0.85,
    smoothing: 0.6,
    streamline: 0.55,
    taperStart: 12,
    taperEnd: 24,
    usePressure: true,
    tilt: 0.2,
  },
  mono: {
    label: 'Monoline',
    sizes: [1, 2, 3, 4, 6],
    thinning: 0,
    smoothing: 0.4,
    streamline: 0.4,
    taperStart: 0,
    taperEnd: 0,
    usePressure: false,
    tilt: 0,
  },
};

export const PEN_ORDER: PenKind[] = ['ballpoint', 'fountain', 'brush', 'mono'];

export function toFreehandOptions(pen: PenKind, size: number, last: boolean): StrokeOptions {
  const p = PEN_PRESETS[pen];
  return {
    size,
    thinning: p.thinning,
    smoothing: p.smoothing,
    streamline: p.streamline,
    simulatePressure: false,
    start: { taper: p.taperStart, cap: true },
    end: { taper: p.taperEnd, cap: true },
    last,
  };
}

/**
 * Pressure as recorded for a pen: altitude-adjusted for tilt-sensitive pens.
 * altitude is radians (π/2 = upright); undefined when the device doesn't report it.
 */
export function capturePressure(pen: PenKind, pressure: number, altitude?: number): number {
  const preset = PEN_PRESETS[pen];
  if (!preset.usePressure) return 0.5;
  const p = pressure > 0 ? pressure : 0.5;
  if (altitude === undefined || preset.tilt === 0) return p;
  const tiltAmount = 1 - Math.min(Math.max(altitude / (Math.PI / 2), 0), 1);
  return Math.min(1, p * (1 + preset.tilt * tiltAmount));
}

/** Highlighter: an even chisel line with flat ends; pressure and tilt don't change its width. */
export function highlighterOptions(size: number, last: boolean): StrokeOptions {
  return {
    size,
    thinning: 0,
    smoothing: 0.6,
    streamline: 0.5,
    simulatePressure: false,
    start: { taper: 0, cap: false },
    end: { taper: 0, cap: false },
    last,
  };
}
