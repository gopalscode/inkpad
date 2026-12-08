import type { BBox, ID } from '../model/types';

const overlaps = (a: BBox, b: BBox): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Uniform-grid spatial index. Handwriting is spread evenly enough that this beats an R-tree for simplicity. */
export class SpatialGrid {
  private cells = new Map<string, Set<ID>>();
  private boxes = new Map<ID, BBox>();

  constructor(private cell = 256) {}

  private forCells(b: BBox, fn: (key: string) => void): void {
    const c = this.cell;
    for (let cx = Math.floor(b[0] / c); cx <= Math.floor(b[2] / c); cx++)
      for (let cy = Math.floor(b[1] / c); cy <= Math.floor(b[3] / c); cy++) fn(`${cx},${cy}`);
  }

  insert(id: ID, bbox: BBox): void {
    if (this.boxes.has(id)) this.remove(id);
    this.boxes.set(id, bbox);
    this.forCells(bbox, (k) => {
      let set = this.cells.get(k);
      if (!set) this.cells.set(k, (set = new Set()));
      set.add(id);
    });
  }

  remove(id: ID): void {
    const bbox = this.boxes.get(id);
    if (!bbox) return;
    this.boxes.delete(id);
    this.forCells(bbox, (k) => {
      const set = this.cells.get(k);
      set?.delete(id);
      if (set && set.size === 0) this.cells.delete(k);
    });
  }

  query(bbox: BBox): Set<ID> {
    const out = new Set<ID>();
    this.forCells(bbox, (k) => {
      const set = this.cells.get(k);
      if (!set) return;
      for (const id of set) if (!out.has(id) && overlaps(this.boxes.get(id)!, bbox)) out.add(id);
    });
    return out;
  }

  clear(): void {
    this.cells.clear();
    this.boxes.clear();
  }
}
