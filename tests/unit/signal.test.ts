import { describe, expect, it, vi } from 'vitest';
import { effect, signal } from '../../src/app/signal';

describe('signal', () => {
  it('holds a value and notifies subscribers on change only', () => {
    const s = signal(1);
    const fn = vi.fn();
    const stop = effect(() => fn(s.value));
    expect(fn).toHaveBeenLastCalledWith(1);
    s.value = 2;
    expect(fn).toHaveBeenLastCalledWith(2);
    s.value = 2;
    expect(fn).toHaveBeenCalledTimes(2);
    stop();
    s.value = 3;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('tracks several signals in one effect', () => {
    const a = signal('a');
    const b = signal('b');
    const seen: string[] = [];
    effect(() => seen.push(a.value + b.value));
    b.value = 'c';
    expect(seen).toEqual(['ab', 'ac']);
  });
});
