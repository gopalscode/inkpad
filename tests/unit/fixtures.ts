import { strokeBBox, type Stroke } from '../../src/model/types';
import type { ShapeItem } from '../../src/items/types';
import { itemBBox } from '../../src/items/geometry';
import { IDENTITY, type Matrix } from '../../src/model/matrix';

/** A 100 × 50 rectangle item, outlined or filled. */
export function rect(id: string, transform: Matrix = IDENTITY, fill: 'none' | 'solid' = 'none'): ShapeItem {
  const item: ShapeItem = {
    id,
    pageId: 'p1',
    kind: 'shape',
    w: 100,
    h: 50,
    transform,
    bbox: [0, 0, 0, 0],
    z: 1,
    createdAt: 1,
    data: { shape: 'rect', color: '#111', width: 2, fill },
  };
  item.bbox = itemBBox(item);
  return item;
}

/** A horizontal pen stroke from x 0 to 100 at height y, 11 points. */
export function hline(id: string, y = 0, size = 2): Stroke {
  const n = 11;
  const points = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) points.set([i * 10, y, 0.5, i * 10], i * 4);
  return {
    id,
    pageId: 'p',
    tool: 'pen',
    pen: 'ballpoint',
    color: '#000',
    size,
    opacity: 1,
    points,
    bbox: strokeBBox(points, size),
    z: 1,
    createdAt: 0,
  };
}
