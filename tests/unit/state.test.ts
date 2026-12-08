import { describe, expect, it } from 'vitest';
import { ToolState } from '../../src/tools/state';

describe('ToolState', () => {
  it('remembers colour, size and opacity per tool', () => {
    const t = new ToolState();
    const before = t.ink.ballpoint.value;
    t.setInk('fountain', { color: '#d14b3c', size: 6 });
    expect(t.ink.fountain.value).toMatchObject({ color: '#d14b3c', size: 6 });
    expect(t.ink.ballpoint.value).toEqual(before);
  });

  it('previous() is the tool before the current one', () => {
    const t = new ToolState();
    t.select('brush');
    t.select('eraser');
    expect(t.previous()).toBe('brush');
    t.select('eraser');
    expect(t.previous()).toBe('brush');
  });

  it('highlighter defaults to a translucent yellow', () => {
    const h = new ToolState().ink.highlighter.value;
    expect(h.opacity).toBeLessThan(0.5);
    expect(h.color.toLowerCase()).toBe('#f2c94c');
  });

  it('round-trips through JSON', () => {
    const t = new ToolState();
    t.select('lasso');
    t.setInk('mono', { opacity: 0.6 });
    t.eraser.value = { ...t.eraser.value, mode: 'stroke', switchBack: true };
    t.laser.value = { delayMs: 4000 };
    t.recents.value = ['#111111'];
    const u = ToolState.fromJSON(JSON.parse(JSON.stringify(t.toJSON())));
    expect(u.toJSON()).toEqual(t.toJSON());
  });

  it('falls back to defaults for garbage input', () => {
    const d = new ToolState().toJSON();
    expect(ToolState.fromJSON(null).toJSON()).toEqual(d);
    expect(ToolState.fromJSON({ tool: 'nope', ink: 5 }).toJSON()).toEqual(d);
  });

  it('remembers the shape and fill to insert, and rejects unknown ones', () => {
    const s = new ToolState();
    s.shape.value = { kind: 'ellipse', fill: 'tint' };
    expect(ToolState.fromJSON(JSON.parse(JSON.stringify(s.toJSON()))).shape.peek()).toEqual({
      kind: 'ellipse',
      fill: 'tint',
    });
    expect(ToolState.fromJSON({ shape: { kind: 'star', fill: 'glow' } }).shape.peek()).toEqual({
      kind: 'rect',
      fill: 'none',
    });
  });

  it('clamps the laser delay to 1..5 s', () => {
    expect(ToolState.fromJSON({ laser: { delayMs: 99999 } }).laser.value.delayMs).toBe(5000);
  });
});
