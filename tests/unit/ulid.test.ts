import { describe, expect, it } from 'vitest';
import { ulid } from '../../src/model/ulid';

describe('ulid', () => {
  it('is 26 Crockford base32 characters', () => {
    expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('sorts in creation order within the same millisecond', () => {
    const ids = Array.from({ length: 50 }, () => ulid(1_700_000_000_000));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(50);
  });

  it('sorts by time across milliseconds', () => {
    expect(ulid(1000) < ulid(2000)).toBe(true);
  });
});
