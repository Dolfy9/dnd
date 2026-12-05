import clipping, { type MultiPolygon, type Polygon } from "polygon-clipping";

function roundGeometry(geometry: Polygon | MultiPolygon, scale: number): Polygon | MultiPolygon {
  const round = (polygon: Polygon): Polygon => polygon.map(ring =>
    ring.map(([x, y]) => [Math.round(x * scale) / scale, Math.round(y * scale) / scale]));
  return typeof geometry[0]?.[0]?.[0] === "number" ? round(geometry as Polygon) : (geometry as MultiPolygon).map(round);
}

function robust(operation: keyof typeof clipping): typeof clipping.union {
  return (geometry, ...others) => {
    try {
      return clipping[operation](geometry, ...others);
    } catch {
      try {
        return clipping[operation](roundGeometry(geometry, 1e9), ...others.map(other => roundGeometry(other, 1e9)));
      } catch {
        return clipping[operation](roundGeometry(geometry, 1e6), ...others.map(other => roundGeometry(other, 1e6)));
      }
    }
  };
}

export const recoveryClipping = {
  difference: robust("difference"),
  intersection: robust("intersection"),
  union: robust("union"),
  xor: robust("xor"),
};
