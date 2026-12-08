import { afterEach, describe, expect, it } from 'vitest';
import { debugEnabled, mountEventLog } from '../../src/app/eventlog';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

describe('debugEnabled', () => {
  it('turns on with ?debug=1 and stays on without it (the Home Screen app has no query)', () => {
    const s = store();
    expect(debugEnabled('?debug=1', s)).toBe(true);
    expect(debugEnabled('', s)).toBe(true);
  });

  it('turns off with ?debug=0', () => {
    const s = store();
    debugEnabled('?debug=1', s);
    expect(debugEnabled('?debug=0', s)).toBe(false);
    expect(debugEnabled('', s)).toBe(false);
  });

  it('is off by default', () => {
    expect(debugEnabled('', store())).toBe(false);
  });
});

describe('mountEventLog', () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.replaceChildren();
  });

  it('shows the build and logs native events with whether the app cancelled them', () => {
    const host = document.createElement('div');
    document.body.append(host);
    stop = mountEventLog(host, 'abc1234');
    const panel = host.querySelector('.event-log')!;
    expect(panel.textContent).toContain('abc1234');

    const canceller = (e: Event) => e.preventDefault();
    document.body.addEventListener('contextmenu', canceller);
    document.body.dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }));
    document.body.removeEventListener('contextmenu', canceller);

    const text = panel.textContent!;
    expect(text).toMatch(/contextmenu.*cancelled/);
    expect(text).toMatch(/selectstart.*NOT cancelled/);
  });

  it('never renders event data as HTML', () => {
    const host = document.createElement('div');
    document.body.append(host);
    stop = mountEventLog(host, '<img src=x>');
    expect(host.querySelector('img')).toBeNull();
  });
});
