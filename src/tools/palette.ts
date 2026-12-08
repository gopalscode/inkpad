/** 12 inks chosen to read on both cream and dark paper (black/white each suit one). */
export const PALETTE: string[] = [
  '#1d1b19', // graphite
  '#f4f1ea', // chalk
  '#8a8379', // stone
  '#2f5bd3', // ink blue
  '#1b8a9e', // teal
  '#2e8b57', // green
  '#8fb339', // moss
  '#e0a04a', // amber
  '#e8762d', // orange
  '#d14b3c', // red
  '#c2477f', // rose
  '#7a4fc9', // violet
];

export const isHex = (s: string): boolean => /^#[0-9a-fA-F]{6}$/.test(s);

export function pushRecent(list: string[], c: string): string[] {
  const color = c.toLowerCase();
  return [color, ...list.filter((x) => x.toLowerCase() !== color)].slice(0, 8);
}

/** h 0..360, s and b 0..1 (floats, so hex round-trips exactly). */
export function hexToHsb(hex: string): { h: number; s: number; b: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const bl = (n & 255) / 255;
  const max = Math.max(r, g, bl);
  const min = Math.min(r, g, bl);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - bl) / d) % 6;
    else if (max === g) h = (bl - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, b: max };
}

export function hsbToHex(h: number, s: number, b: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return b - b * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}

/** The default ink: graphite on light paper, shown as light ink on dark paper (as in Apple Notes). */
export const DEFAULT_INK = '#1d1b19';
/** How the default ink looks on dark paper; M1 stored this value for strokes drawn in dark mode. */
export const DEFAULT_INK_DARK = '#ebe6dc';

/** The colour to paint for a stored colour. Only the default ink adapts; every chosen colour stays. */
export function displayColor(color: string, dark: boolean): string {
  const c = color.toLowerCase();
  if (c === DEFAULT_INK || c === DEFAULT_INK_DARK) return dark ? DEFAULT_INK_DARK : DEFAULT_INK;
  return color;
}
