import { samePoint } from "./audit";
import type { Border, Point } from "./audit";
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
      (i === index && j === k) || (start && k <= first) || (end && k >= last) ? point : p);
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
        next.body[key === "junctionStart" ? 0 : next.body.length - 1] = point;
      }
    }
    return next;
  });
}
