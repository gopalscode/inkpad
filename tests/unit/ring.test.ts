import { describe, expect, it } from 'vitest';
import { ringSlotAt } from '../../src/input/hold';

const R = 76;
const at = (deg: number, r = R) => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * r, -Math.cos(a) * r] as const; // 0° = 12 o'clock, clockwise, y down
};

describe('ringSlotAt', () => {
  it('maps the eight compass directions to slots 0–7, clockwise from 12 o’clock', () => {
    const slots = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => ringSlotAt(...at(d), 8, 28, 130));
    expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('snaps to the nearest slot, wrapping past 12 o’clock', () => {
    expect(ringSlotAt(...at(20), 8, 28, 130)).toBe(0);
    expect(ringSlotAt(...at(350), 8, 28, 130)).toBe(0);
    expect(ringSlotAt(...at(25), 8, 28, 130)).toBe(1);
  });

  it('inside the inner radius is the centre, beyond the outer radius is nothing', () => {
    expect(ringSlotAt(0, 0, 8, 28, 130)).toBe('centre');
    expect(ringSlotAt(...at(90, 27), 8, 28, 130)).toBe('centre');
    expect(ringSlotAt(...at(90, 131), 8, 28, 130)).toBeNull();
  });
});
