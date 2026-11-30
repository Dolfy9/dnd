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
