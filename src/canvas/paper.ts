export type PaperTemplate = 'plain' | 'dotted' | 'ruled' | 'grid';
export interface PaperSpec {
  template: PaperTemplate;
  color: 'theme';
}
export const PAPER_TEMPLATES: PaperTemplate[] = ['plain', 'dotted', 'ruled', 'grid'];

/** Page units between marks at 100% zoom. */
const STEP: Record<PaperTemplate, number> = { plain: 24, dotted: 24, ruled: 32, grid: 24 };
/** Marks never sit closer than this on screen; the step doubles until they don't. */
const MIN_GAP_PX = 12;

/** Any stored paper as a valid spec. v0.1 stored 'blank', which drew dots. */
export function normalizePaper(v: unknown): PaperSpec {
  const t = (v as { template?: unknown } | null)?.template;
  return {
    template: PAPER_TEMPLATES.includes(t as PaperTemplate) ? (t as PaperTemplate) : 'dotted',
    color: 'theme',
  };
}

export interface PaperMarks {
  dots: [number, number][];
  hLines: number[];
  vLines: number[];
  /** Page units between marks after doubling. */
  step: number;
}

/** Where the paper's marks fall on a w × h screen (CSS px) for a view at (x, y, zoom). */
export function paperMarks(
  t: PaperTemplate,
  view: { x: number; y: number; zoom: number },
  w: number,
  h: number,
): PaperMarks {
  let step = STEP[t];
  while (step * view.zoom < MIN_GAP_PX) step *= 2;
  const marks: PaperMarks = { dots: [], hLines: [], vLines: [], step };
  if (t === 'plain') return marks;
  const xs: number[] = [];
  const ys: number[] = [];
  const x1 = view.x + w / view.zoom;
  const y1 = view.y + h / view.zoom;
  for (let px = Math.ceil(view.x / step) * step; px <= x1; px += step) xs.push((px - view.x) * view.zoom);
  for (let py = Math.ceil(view.y / step) * step; py <= y1; py += step) ys.push((py - view.y) * view.zoom);
  if (t === 'dotted') for (const y of ys) for (const x of xs) marks.dots.push([x, y]);
  if (t === 'ruled' || t === 'grid') marks.hLines = ys;
  if (t === 'grid') marks.vLines = xs;
  return marks;
}
