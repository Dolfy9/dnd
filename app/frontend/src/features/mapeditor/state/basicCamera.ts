export type Point = { x: number; y: number };
export type Camera = Point & { zoom: number };
export const FIT: Camera = { x: 0, y: 0, zoom: 1 };

export function moveCamera(camera: Camera, size: Point, from: Point, to: Point, scale = 1): Camera {
  const zoom = Math.max(1, Math.min(8, camera.zoom * scale));
  const ratio = camera.zoom / zoom;
  return {
    zoom,
    x: Math.max(0, Math.min(size.x * (1 - 1 / zoom), from.x - (to.x - camera.x) * ratio)),
    y: Math.max(0, Math.min(size.y * (1 - 1 / zoom), from.y - (to.y - camera.y) * ratio)),
  };
}

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Obdélník viditelné oblasti v mapových buňkách (stejný tvar jako CameraRect z MapCamera). */
export type BasicRect = { cx: number; cy: number; w: number; h: number };

/** Kamera základní mapy → viditelný obdélník v buňkách.
 *  viewBox = "x y mapW/zoom mapH/zoom" → pod meet je viditelná právě tato oblast
 *  (letterbox na jiný poměr stran stage obsah neprořezává). */
export function basicRectFromCamera(camera: Camera, mapW: number, mapH: number, px: number): BasicRect {
  const w = mapW / Math.max(1e-6, camera.zoom);
  const h = mapH / Math.max(1e-6, camera.zoom);
  return { cx: (camera.x + w / 2) / px, cy: (camera.y + h / 2) / px, w: w / px, h: h / px };
}

/** CameraRect (buňky) → viewBox v pixelech mapy; SVG meet ho samo contain-fitne. */
export function viewBoxForRect(rect: BasicRect, px: number): { x: number; y: number; w: number; h: number } {
  const w = rect.w * px, h = rect.h * px;
  return { x: rect.cx * px - w / 2, y: rect.cy * px - h / 2, w, h };
}
