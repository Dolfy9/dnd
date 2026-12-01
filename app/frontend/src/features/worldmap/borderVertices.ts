import { samePoint, type Border, type Point } from "./audit";

type VertexOrigin = { parents: Point[]; moved: boolean };
const origins = new WeakMap<Point, VertexOrigin>();
export const removedEnds = new WeakMap<Border[], [Point, Point][]>();

export function derivedVertex(point: Point, parents: Point[], moved = false): Point {
  const vertex: Point = [...point];
  origins.set(vertex, { parents, moved });
  return vertex;
}

export type BorderVertices = { ids: number[][][]; moved: Record<number, Point> };

function baseVertices(base: Border[]): BorderVertices {
  let id = 0;
  return { ids: base.map(line => line.body.map(() => [id++])), moved: {} };
}

export function trackBorderVertices(base: Border[], previous: Border[], next: Border[], state = baseVertices(base)): BorderVertices {
  const original = base.flatMap(line => line.body);
  const live = new Map<Point, number[]>();
  previous.forEach((line, i) => line.body.forEach((point, j) => {
    const ids = state.ids[i]?.[j] ?? [];
    live.set(point, [...new Set([...(live.get(point) ?? []), ...ids])]);
  }));
  const moved = { ...state.moved };
  const resolve = (point: Point): [number, boolean][] => {
    const ids = live.get(point);
    if (ids) return ids.map(id => [id, false]);
    const origin = origins.get(point);
    return origin?.parents.flatMap(parent => resolve(parent).map(([id, changed]): [number, boolean] =>
      [id, changed || origin.moved])) ?? [];
  };
  const displace = (id: number, point: Point) => {
    if (samePoint(original[id], point)) delete moved[id];
    else moved[id] = point;
  };
  const ids = next.map(line => line.body.map(point => {
    const links = resolve(point);
    links.forEach(([id, changed]) => { if (changed) displace(id, point); });
    return [...new Set(links.map(([id]) => id))];
  }));
  removedEnds.get(next)?.forEach(([before, after]) => {
    live.get(before)?.forEach(id => displace(id, after));
  });
  return { ids, moved };
}

export function mappedBorderVertices(base: Border[], state: BorderVertices): Point[][] {
  let id = 0;
  return base.map(line => line.body.map(point => state.moved[id++] ?? point));
}
