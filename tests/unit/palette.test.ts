import { describe, expect, it } from 'vitest';
import { hexToHsb, hsbToHex, isHex, PALETTE, pushRecent, displayColor } from '../../src/tools/palette';

describe('palette', () => {
  it('has 12 distinct valid colours', () => {
    expect(PALETTE).toHaveLength(12);
    expect(new Set(PALETTE).size).toBe(12);
    for (const c of PALETTE) expect(isHex(c)).toBe(true);
  });

  it('hex and HSB round-trip for every palette colour', () => {
    for (const c of PALETTE) {
      const { h, s, b } = hexToHsb(c);
      expect(hsbToHex(h, s, b)).toBe(c);
    }
  });

  it('validates hex input', () => {
    expect(isHex('#a1B2c3')).toBe(true);
    expect(isHex('a1b2c3')).toBe(false);
    expect(isHex('#abc')).toBe(false);
    expect(isHex('#gggggg')).toBe(false);
  });

  it('recents dedupe, put newest first and keep 8', () => {
    let r: string[] = [];
    for (let i = 0; i < 10; i++) r = pushRecent(r, `#00000${i}`);
    expect(r).toHaveLength(8);
    expect(r[0]).toBe('#000009');
    r = pushRecent(r, '#000005');
    expect(r[0]).toBe('#000005');
    expect(r.filter((c) => c === '#000005')).toHaveLength(1);
  });
});

describe('displayColor', () => {
  it('swaps default graphite ink for light ink on dark paper, both ways', () => {
    expect(displayColor('#1d1b19', true)).toBe('#ebe6dc');
    expect(displayColor('#1d1b19', false)).toBe('#1d1b19');
    // M1 stored the dark-mode default as drawn; it reads as graphite on light paper
    expect(displayColor('#ebe6dc', false)).toBe('#1d1b19');
  });

  it('leaves every other colour, chalk included, exactly as chosen', () => {
    expect(displayColor('#f4f1ea', false)).toBe('#f4f1ea');
    expect(displayColor('#d14b3c', true)).toBe('#d14b3c');
  });
});
