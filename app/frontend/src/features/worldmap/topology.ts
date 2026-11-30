import { samePoint } from "./audit";
import type { Border, Point, WorldLine } from "./audit";

export const junctionKeys = ["junctionStart", "junctionEnd"] as const;
export type JunctionKey = typeof junctionKeys[number];
export function junctionAt(line: Border, index: number): JunctionKey | undefined {
  if (index === 0) return "junctionStart";
  if (index === line.body.length - 1) return "junctionEnd";
}
export function junctions(borders: Border[]) {
  const result = new Map<string, { line: number; vertex: number; point: Point }[]>();
  borders.forEach((border, line) => junctionKeys.forEach(key => {
    const id = border[key];
    if (!id) return;
    const vertex = key === "junctionStart" ? 0 : border.body.length - 1, point = border.body[vertex];
    result.set(id, [...(result.get(id) ?? []), { line, vertex, point }]);
  }));
  return result;
}

const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const between = (a: number, x: number, b: number) => x >= Math.min(a,b) && x <= Math.max(a,b);
const interior = (p: Point, a: Point, b: Point) => !samePoint(p, a) && !samePoint(p, b)
  && between(a[0], p[0], b[0]) && between(a[1], p[1], b[1]);
export function crosses(a: Point, b: Point, c: Point, d: Point) {
  if (samePoint(a,b) || samePoint(c,d) || Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
      Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
      Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false;
  const ac = turn(a,b,c), ad = turn(a,b,d), ca = turn(c,d,a), cb = turn(c,d,b);
  return (ac * ad < 0 && ca * cb < 0) || (ac === 0 && interior(c,a,b)) ||
    (ad === 0 && interior(d,a,b)) || (ca === 0 && interior(a,c,d)) || (cb === 0 && interior(b,c,d)) ||
    ((samePoint(a,c) && samePoint(b,d)) || (samePoint(a,d) && samePoint(b,c)));
}

export function moveVertex<T extends Border>(lines: T[], i: number, j: number, point: Point): T[] {
  const line = lines[i], key = junctionAt(line, j), link = key && line[key];
  if (samePoint(line.body[j], point)) return lines;
  return lines.map((record, index) => {
    const start = (index === i && j === 0) || (link && record.junctionStart === link);
    const end = (index === i && j === record.body.length - 1) || (link && record.junctionEnd === link);
    if (start || end) {
      let body = record.body;
      if (start) body = reconnectEndpoint(body, point);
      if (end) body = reconnectEndpoint([...body].reverse(), point).reverse();
      return { ...record, body };
    }
    const changed = record.body.map((p, k) => i === index && j === k ? point : p);
    return changed.every((p, k) => p === record.body[k]) ? record : { ...record, body: changed };
  });
}

export function reconnectEndpoint(line: Point[], point: Point, neighbours: Border[] = []): Point[] {
  let i = 0;
  for (; i < line.length - 2; i++) {
    const [x, y] = line[i], [nx, ny] = line[i + 1];
    const dx = nx - x, dy = ny - y;
    if ((dx || dy) && !samePoint(point, line[i + 1])
      && (point[0] - nx) * dx + (point[1] - ny) * dy <= 0) break;
  }
  const initial = i, check = Math.min(line.length - 1, i + 48);
  for (; i < check; i++) {
    const next = line[i + 1];
    if (!neighbours.some(border => border.body.slice(1).some((p, k) => crosses(point, next, border.body[k], p)))) break;
  }
  return [point, ...line.slice((i < check ? i : initial) + 1)];
}

export function attachJunction(lines: Border[], first: [number,number], second: [number,number], createId: () => string): Border[] {
  const [a, v] = first, [b, w] = second;
  const aKey = junctionAt(lines[a], v), bKey = junctionAt(lines[b], w);
  if (!aKey || !bKey || a === b) return lines;
  const previous = lines[b][bKey], id = lines[a][aKey] ?? previous ?? createId(), point = lines[a].body[v];
  return lines.map((line,i) => {
    const next = { ...line, body: [...line.body] };
    for (const key of junctionKeys) {
      if ((i === a && key === aKey) || (i === b && key === bKey) || (previous && line[key] === previous)) {
        next[key] = id;
        next.body[key === "junctionStart" ? 0 : next.body.length - 1] = point;
      }
    }
    return next;
  });
}

type Segment = [Point,Point];
const segments = (line?: WorldLine): Segment[] => line?.body.slice(1)
  .map((p, i): Segment => [line.body[i], p]).filter(([a,b]) => !samePoint(a,b)) ?? [];
function crossingPairs(a: Segment[], b: Segment[], sameLine: boolean) {
  const found = new Set<string>();
  for (let i = 0; i < a.length; i++) for (let j = sameLine ? i + 1 : 0; j < b.length; j++) {
    if (!crosses(...a[i], ...b[j])) continue;
    found.add([a[i], b[j]].map(segment => segment.map(p => p.join(",")).sort().join("-")).sort().join("/"));
  }
  return found;
}
export function validateLines(lines: Border[], base: Border[], borders: boolean, checkBetween = borders) {
  if (borders) for (const [id, linked] of junctions(lines)) {
    if (linked.length < 2 || !linked[0].point || linked.some(e => !e.point || !samePoint(e.point, linked[0].point))) {
      return `Rozpojený uzel hranic: ${id}.`;
    }
  }
  const edited = lines.map((line, i) => !base[i] || line.body !== base[i].body && JSON.stringify(line.body) !== JSON.stringify(base[i].body));
  for (let i = 0; i < lines.length; i++) {
    if (edited[i] && new Set(lines[i].body.map(p => p.join(","))).size < 2) return "Linie musí mít nejméně dva různé body.";
    for (let j = i; j < (checkBetween ? lines.length : i + 1); j++) {
      if (!edited[i] && !edited[j]) continue;
      const next = crossingPairs(segments(lines[i]), segments(lines[j]), i === j);
      if (!next.size) continue;
      const original = crossingPairs(segments(base[i]), segments(base[j]), i === j);
      if ([...next].some(hit => !original.has(hit))) return `Křížení nebo překryv: ${lines[i].pozn || i+1} / ${lines[j].pozn || j+1}.`;
    }
  }
  return undefined;
}
