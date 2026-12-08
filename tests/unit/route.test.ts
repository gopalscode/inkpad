import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute } from '../../src/app/route';

describe('route', () => {
  it('round-trips notebook and page ids', () => {
    const q = formatRoute('01NB', '01PG');
    expect(q).toBe('?n=01NB&p=01PG');
    expect(parseRoute(q)).toEqual({ n: '01NB', p: '01PG' });
  });

  it('ignores unknown params and missing values', () => {
    expect(parseRoute('?e2e=1&n=X')).toEqual({ n: 'X' });
    expect(parseRoute('')).toEqual({});
  });

  it('keeps the e2e flag when formatting', () => {
    expect(formatRoute('A', 'B', '?e2e=1')).toBe('?n=A&p=B&e2e=1');
  });
});
