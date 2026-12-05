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
