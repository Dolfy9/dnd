import { samePoint } from "./audit";
import type { Border, Point } from "./audit";
import { derivedVertex, removedEnds } from "./borderVertices";
import { junctionKeys } from "../../../../../web/assets/svet_topology.js";

export { junctions, validateLines } from "../../../../../web/assets/svet_topology.js";

export type JunctionKey = typeof junctionKeys[number];
export function junctionAt(line: Border, index: number): JunctionKey | undefined {
  if (index === 0) return "junctionStart";
  if (index === line.body.length - 1) return "junctionEnd";
}

export function moveVertex<T extends Border>(lines: T[], i: number, j: number, point: Point): T[] {
  const line = lines[i], key = junctionAt(line, j), link = key && line[key];
  if (samePoint(line.body[j], point)) return lines;
  return lines.map((record, index) => {
    const start = (index === i && j === 0) || (link && record.junctionStart === link);
    const end = (index === i && j === line.body.length - 1) || (link && record.junctionEnd === link);
    let first = 0, last = record.body.length - 1;
    if (start && link) while (first < last && samePoint(record.body[first + 1], record.body[0])) first++;
    if (end && link) while (last > first && samePoint(record.body[last - 1], record.body[record.body.length - 1])) last--;
    const changed = record.body.map((p, k) =>
      (i === index && j === k) || (start && k <= first) || (end && k >= last)
        ? samePoint(p, point) ? p : derivedVertex(point, [p], true) : p);
    return changed.every((p, k) => p === record.body[k]) ? record : { ...record, body: changed };
  });
}

export function moveVertexGroup(lines: Border[], i: number, anchor: number, vertices: number[], target: Point, max: Point) {
  const body = lines[i].body;
  const [x, y] = body[anchor];
  const selected = vertices.includes(anchor) ? vertices.filter(j => body[j]) : [anchor];
  const points = selected.map(j => body[j]);
  const dx = Math.max(-Math.min(...points.map(p => p[0])), Math.min(target[0] - x, max[0] - Math.max(...points.map(p => p[0]))));
  const dy = Math.max(-Math.min(...points.map(p => p[1])), Math.min(target[1] - y, max[1] - Math.max(...points.map(p => p[1]))));
  return selected.reduce((result, j) => moveVertex(result, i, j, [body[j][0] + dx, body[j][1] + dy]), lines);
}

export const lineId = (line: Border, i: number) => line.id ?? `atlas-line:${i}`;
export const identifyLines = (lines: Border[]) => lines.map((line, i) => line.id ? line : { ...line, id: lineId(line, i) });

export function alignBaseLines(lines: Border[], base: Border[]) {
  const byId = new Map(base.map((line, i) => [lineId(line, i), line]));
  return lines.map((line, i) => byId.get(lineId(line, i)));
}

export function deleteLine(lines: Border[], index: number) {
  const ids = junctionKeys.map(key => lines[index][key]).filter(Boolean);
  const remaining = identifyLines(lines).filter((_, i) => i !== index);
  return remaining.map(line => {
    const orphaned = junctionKeys.filter(key => ids.includes(line[key]) &&
      remaining.filter(other => junctionKeys.some(k => other[k] === line[key])).length < 2);
    if (!orphaned.length) return line;
    const next = { ...line };
    orphaned.forEach(key => delete next[key]);
    return next;
  });
}

export function curveSegment(line: Border, index: number, through: Point, max: Point) {
  const [a, b] = line.body.slice(index, index + 2);
  if (samePoint(a, b)) return line;
  const control = through.map((p, axis) => 2 * p - (a[axis] + b[axis]) / 2);
  const points = Array.from({ length: 7 }, (_, i) => {
    const t = (i + 1) / 8, u = 1 - t;
    return [0, 1].map(axis => Math.min(max[axis], Math.max(0,
      u*u*a[axis] + 2*u*t*control[axis] + t*t*b[axis]))) as Point;
  });
  return { ...line, body: [...line.body.slice(0, index + 1), ...points, ...line.body.slice(index + 1)] };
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
        const index = key === "junctionStart" ? 0 : next.body.length - 1;
        const old = next.body[index];
        if (!samePoint(old, point)) next.body[index] = derivedVertex(point, [old], true);
      }
    }
    return next;
  });
}

export type VertexRef = { line: number; vertex: number };

const distanceSquared = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

export function selectVerticesInBox(lines: Border[], from: Point, to: Point): VertexRef[] {
  const left = Math.min(from[0], to[0]), right = Math.max(from[0], to[0]);
  const top = Math.min(from[1], to[1]), bottom = Math.max(from[1], to[1]);
  return lines.flatMap((line, i) => line.body.flatMap((point, vertex) =>
    point[0] >= left && point[0] <= right && point[1] >= top && point[1] <= bottom ? [{ line: i, vertex }] : []));
}

export function snapPoint(point: Point, lines: Border[], exclude?: VertexRef, threshold = 14): Point {
  let best = point, distance = threshold ** 2;
  let vertexDistance = threshold ** 2;
  lines.forEach((line, lineIndex) => line.body.forEach((candidate, vertex) => {
    if (exclude?.line === lineIndex && exclude.vertex === vertex) return;
    const next = distanceSquared(point, candidate);
    if (next < vertexDistance) { vertexDistance = next; best = candidate; }
  }));
  if (best !== point) return [...best] as Point;
  lines.forEach((line, lineIndex) => {
    line.body.forEach((candidate, vertex) => {
      if (exclude?.line === lineIndex && exclude.vertex === vertex) return;
      const next = distanceSquared(point, candidate);
      if (next < distance) { distance = next; best = candidate; }
    });
    for (let i = 0; i < line.body.length - 1; i++) {
      if (exclude?.line === lineIndex && (exclude.vertex === i || exclude.vertex === i + 1)) continue;
      const a = line.body[i], b = line.body[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
      if (!dx && !dy) continue;
      const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      const candidate: Point = [a[0] + dx * t, a[1] + dy * t];
      const next = distanceSquared(point, candidate);
      if (next < distance) { distance = next; best = candidate; }
    }
  });
  return best === point ? point : [...best] as Point;
}

export function reverseLine<T extends Border>(line: T): T {
  return { ...line, body: [...line.body].reverse(), junctionStart: line.junctionEnd, junctionEnd: line.junctionStart };
}

function simplifyRange(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points;
  let furthest = 0, distance = 0;
  const [a, b] = [points[0], points[points.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], denominator = Math.hypot(dx, dy) || 1;
  points.slice(1, -1).forEach((point, index) => {
    const current = Math.abs(dy * point[0] - dx * point[1] + b[0] * a[1] - b[1] * a[0]) / denominator;
    if (current > distance) { distance = current; furthest = index + 1; }
  });
  if (distance <= tolerance) return [a, b];
  return [...simplifyRange(points.slice(0, furthest + 1), tolerance).slice(0, -1),
    ...simplifyRange(points.slice(furthest), tolerance)];
}

export function simplifyLine<T extends Border>(line: T, tolerance = 2): T {
  const body = simplifyRange(line.body, tolerance);
  return body.length < 2 ? line : { ...line, body };
}

export function splitLine(lines: Border[], index: number, vertex: number, createId: () => string): Border[] {
  const identified = identifyLines(lines), line = identified[index];
  if (!line || vertex <= 0 || vertex >= line.body.length - 1) return lines;
  const first = { ...line, id: line.id ?? createId(), body: line.body.slice(0, vertex + 1), junctionEnd: undefined };
  const shared = line.body[vertex];
  const second = { ...line, id: createId(), body: [derivedVertex(shared, [shared]), ...line.body.slice(vertex + 1)], junctionStart: undefined };
  return [...identified.slice(0, index), first, second, ...identified.slice(index + 1)];
}

export function joinLineEnds(lines: Border[], first: [number, number], second: [number, number], createId: () => string): Border[] {
  const [a, av] = first, [b, bv] = second;
  if (a === b || !lines[a] || !lines[b] || ![0, lines[a].body.length - 1].includes(av) ||
      ![0, lines[b].body.length - 1].includes(bv)) return lines;
  const left = av === 0 ? reverseLine(lines[a]) : lines[a];
  const right = bv === lines[b].body.length - 1 ? reverseLine(lines[b]) : lines[b];
  if (lines.some((line, i) => i !== a && i !== b &&
      [line.junctionStart, line.junctionEnd].some(id => id && (id === left.junctionEnd || id === right.junctionStart)))) return lines;
  const start = samePoint(left.body[left.body.length - 1], right.body[0]) ? 1 : 0;
  const identified = identifyLines(lines);
  const tail = left.body[left.body.length - 1];
  const head = start ? [...left.body.slice(0, -1), derivedVertex(tail, [tail, right.body[0]])] : left.body;
  const joined = { ...left, id: identified[a].id ?? createId(), body: [...head, ...right.body.slice(start)], junctionEnd: right.junctionEnd };
  return identified.filter((_, i) => i !== a && i !== b).concat(joined);
}

export function removeVertices(lines: Border[], selection: VertexRef[]): Border[] {
  const byLine = new Map<number, Set<number>>();
  selection.forEach(({ line, vertex }) => byLine.set(line, new Set([...(byLine.get(line) ?? []), vertex])));
  const ends: [Point, Point][] = [];
  const next = lines.map((line, i) => {
    const remove = byLine.get(i);
    if (!remove || line.body.length - remove.size < 2 ||
        (remove.has(0) && line.junctionStart) || (remove.has(line.body.length - 1) && line.junctionEnd)) return line;
    const first = line.body.findIndex((_, j) => !remove.has(j));
    let last = line.body.length - 1;
    while (remove.has(last)) last--;
    for (let j = 0; j < first; j++) ends.push([line.body[j], line.body[first]]);
    for (let j = last + 1; j < line.body.length; j++) ends.push([line.body[j], line.body[last]]);
    return { ...line, body: line.body.filter((_, vertex) => !remove.has(vertex)) };
  });
  if (ends.length) removedEnds.set(next, ends);
  return next;
}
