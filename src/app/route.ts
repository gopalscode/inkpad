import type { ID } from '../model/types';

export function parseRoute(search: string): { n?: ID; p?: ID } {
  const q = new URLSearchParams(search);
  const out: { n?: ID; p?: ID } = {};
  const n = q.get('n');
  const p = q.get('p');
  if (n) out.n = n;
  if (p) out.p = p;
  return out;
}

/** Builds ?n=&p=, carrying over the e2e test flag from the current search string. */
export function formatRoute(n: ID, p: ID, current = ''): string {
  const q = new URLSearchParams({ n, p });
  if (new URLSearchParams(current).get('e2e')) q.set('e2e', '1');
  return `?${q.toString()}`;
}
