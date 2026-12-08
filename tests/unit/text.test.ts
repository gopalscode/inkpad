import { describe, expect, it } from 'vitest';
import { layoutText, textBoxHeight } from '../../src/items/text';

/** Every character 8 wide, like a monospace font at about 13 px. */
const mono = (s: string) => s.length * 8;

describe('layoutText', () => {
  it('wraps at word boundaries', () => {
    // 110 wide: 'two pointers' is 96, 'and a sliding' 104
    expect(layoutText('two pointers and a sliding window', 110, mono)).toEqual([
      'two pointers',
      'and a sliding',
      'window',
    ]);
  });

  it('keeps explicit newlines and blank lines', () => {
    expect(layoutText('a\n\nb', 100, mono)).toEqual(['a', '', 'b']);
  });

  it('breaks a word wider than the box by character', () => {
    const lines = layoutText('x'.repeat(200), 80, mono);
    expect(lines.every((l) => mono(l) <= 80)).toBe(true);
    expect(lines.join('')).toBe('x'.repeat(200));
  });

  it('keeps a leading space', () => {
    expect(layoutText(' indented', 200, mono)).toEqual([' indented']);
  });

  it('never returns no lines, so an empty box still has a caret row', () => {
    expect(layoutText('', 100, mono)).toEqual(['']);
  });

  it('lays out 5,000 characters in under 20 ms', () => {
    const words = 'graph search with a priority queue keeps the frontier ordered by cost '.repeat(72);
    const t0 = performance.now();
    const lines = layoutText(words.slice(0, 5000), 300, mono);
    expect(performance.now() - t0).toBeLessThan(20);
    expect(lines.length).toBeGreaterThan(100);
  });

  it('a box grows with its lines', () => {
    expect(textBoxHeight(3, 18)).toBeGreaterThan(textBoxHeight(1, 18));
  });
});
