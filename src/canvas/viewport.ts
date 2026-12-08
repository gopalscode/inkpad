/** page = screen / zoom + (x, y). (x, y) is the page point at the screen's top-left corner. */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function screenToPage(v: View, sx: number, sy: number): [number, number] {
  return [sx / v.zoom + v.x, sy / v.zoom + v.y];
}

export function pageToScreen(v: View, px: number, py: number): [number, number] {
  return [(px - v.x) * v.zoom, (py - v.y) * v.zoom];
}

export function zoomAt(v: View, sx: number, sy: number, factor: number): View {
  const zoom = clampZoom(v.zoom * factor);
  const [px, py] = screenToPage(v, sx, sy);
  return { x: px - sx / zoom, y: py - sy / zoom, zoom };
}

export function panBy(v: View, dsx: number, dsy: number): View {
  return { x: v.x - dsx / v.zoom, y: v.y - dsy / v.zoom, zoom: v.zoom };
}
