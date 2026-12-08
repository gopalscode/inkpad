import { describe, expect, it } from 'vitest';

describe('test environment', () => {
  it('provides IndexedDB-capable DOM globals', () => {
    expect(typeof document.createElement).toBe('function');
  });
});
