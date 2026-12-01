import type { MultiPolygon, Polygon } from "polygon-clipping";
import { ringContains, territoryRings, type Area, type Border, type Point, type Territory } from "./audit";
import type { WorldPlace } from "./places";
import { fraction, replaceEdge } from "./borderSpans";
import { recoveryClipping as clipping } from "./recoveryClipping";
import { identifyLines, splitLine } from "./topology";

const epsilon = 1e-6;
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const at = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const key = (p: Point) => p.map(n => Math.round(n / epsilon)).join(",");
const center = (s: Segment) => at(s.a, s.b, .5);
type Segment = { a: Point; b: Point; line: number; vertex: number };
const segment = (a: Point, b: Point, line = -1, vertex = 0): Segment => ({ a, b, line, vertex });
function segments(points: Point[], line = -1, closed = false) {
  return points.flatMap((a, i) => {
    const b = points[i + 1] ?? (closed ? points[0] : undefined);
    return b && distance(a, b) > epsilon ? [segment(a, b, line, i)] : [];
  });
}
function project(p: Point, { a, b }: Segment) {
  const d = sub(b, a), v = sub(p, a);
  return at(a, b, Math.max(0, Math.min(1, (v[0] * d[0] + v[1] * d[1]) / (d[0] ** 2 + d[1] ** 2))));
}
function intersections(s: Segment, t: Segment): Point[] {
  const { a, b } = s, { a: c, b: d } = t;
  for (const axis of [0, 1] as const) {
    if (Math.min(a[axis], b[axis]) > Math.max(c[axis], d[axis]) + epsilon ||
        Math.min(c[axis], d[axis]) > Math.max(a[axis], b[axis]) + epsilon) return [];
  }
  const u = sub(b, a), v = sub(d, c), w = sub(c, a), det = cross(u, v);
  if (Math.abs(det) < epsilon) {
    if (Math.abs(cross(w, u)) > epsilon * distance(a, b)) return [];
    return [a, b, c, d].filter(p => distance(p, project(p, s)) < epsilon && distance(p, project(p, t)) < epsilon);
  }
  const f = cross(w, v) / det, g = cross(w, u) / det;
  return f >= -epsilon && f <= 1 + epsilon && g >= -epsilon && g <= 1 + epsilon ? [at(a, b, Math.max(0, Math.min(1, f)))] : [];
}
function splitEdges(edges: Segment[]) {
  const splits = edges.map(s => [s.a, s.b]);
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
    const hits = intersections(edges[i], edges[j]);
    if (hits.length) { splits[i].push(...hits); splits[j].push(...hits); }
  }
  return edges.flatMap((s, i) => {
    const points = splits[i].sort((a, b) => distance(a, s.a) - distance(b, s.a));
    return segments(points, s.line).map(edge => ({ ...edge, vertex: s.vertex }));
  });
}
function landNetwork(areas: Area[]) {
  const land = areas.filter(a => a.body.length >= 3 && ["jezero", "ostrov", "pevnina"].includes(a.typ));
  const boxes = land.map(a => a.body.reduce(([x0, y0, x1, y1], [x, y]) =>
    [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)], [Infinity, Infinity, -Infinity, -Infinity]));
  const dry = (p: Point) => {
    for (let i = land.length - 1; i >= 0; i--) {
      const [x0, y0, x1, y1] = boxes[i], [x, y] = p;
      if (x >= x0 && y >= y0 && x <= x1 && y <= y1 && ringContains(land[i].body, p)) return land[i].typ !== "jezero";
    }
    return false;
  };
  const side = (s: Segment, offset: number): Point => {
    const [x, y] = center(s), [dx, dy] = sub(s.b, s.a), len = distance(s.a, s.b);
    return [x - dy / len * offset, y + dx / len * offset];
  };
  const coast = splitEdges(land.flatMap(a => segments(a.body, -1, true)))
    .filter(s => dry(side(s, 1e-5)) !== dry(side(s, -1e-5)));
  return { coast, dry, side };
}

type End = { id: string; point: Point; line: number; vertex: number; label: string };
export type Gap = End;
export type Connection = { id: string; from: End; end?: End; to: Point; target: Segment; length: number };
const names = (b: Border) => /^hranice (.+?) \/ (.+?)(?: \(|$)/.exec(b.pozn ?? "")?.slice(1) ?? [];
export function findBorderGaps(borders: Border[], areas: Area[]) {
  const { coast, dry } = landNetwork(areas);
  const lines = borders.flatMap((b, i) => segments(b.body, i));
  const ends = borders.flatMap((b, line) => {
    if (b.body.length < 2 || distance(b.body[0], b.body[b.body.length - 1]) < epsilon) return [];
    return [0, b.body.length - 1].flatMap(vertex => {
      const point = b.body[vertex], id = `${b.id ?? line}:${vertex ? "k" : "z"}:${key(point)}`;
      const nearCoast = coast.some(s => distance(point, project(point, s)) < epsilon);
      const joined = lines.some(s => s.line !== line && distance(point, project(point, s)) < epsilon);
      const junction = vertex ? b.junctionEnd : b.junctionStart;
      const bound = junction && borders.some((other, i) => {
        if (i === line || !other.body.length) return false;
        return other.junctionStart === junction && distance(other.body[0], point) < epsilon ||
          other.junctionEnd === junction && distance(other.body[other.body.length - 1], point) < epsilon;
      });
      if (nearCoast || joined || bound || !dry(point) && !coast.some(s => distance(point, project(point, s)) <= 2)) return [];
      return [{ id, point, line, vertex, label: b.pozn ?? `Hranice ${line + 1}` }];
    });
  });
  const open = new Map(ends.map(end => [key(end.point), end]));
  const barriers = [...lines, ...coast];
  const candidates = ends.flatMap(from => {
    const sourceNames = names(borders[from.line]);
    return barriers.flatMap(target => {
      if (target.line === from.line) return [];
      const to = project(from.point, target), length = distance(from.point, to);
      if (length < epsilon || length > 85) return [];
      const end = open.get(key(to));
      const share = target.line >= 0 && names(borders[target.line]).some(n => sourceNames.includes(n));
      const id = [key(from.point), key(to)].sort().join("/");
      const s = segment(from.point, to);
      if (length > 2 && !dry(center(s))) return [];
      return [{ id, from, end, to, target, length, s, score: length <= 2 ? length : length + (end && share ? 0 : 35) }];
    }).sort((a, b) => a.score - b.score);
  }).sort((a, b) => a.score - b.score);
  const used = new Set<string>(), connections: Connection[] = [];
  for (const { s, score: _, ...p } of candidates) {
    if (used.has(p.from.id) || p.end && used.has(p.end.id)) continue;
    if (barriers.some(t => intersections(s, t).some(hit =>
      distance(hit, s.a) > epsilon && distance(hit, s.b) > epsilon) ||
      distance(project(center(s), t), center(s)) < epsilon)) continue;
    used.add(p.from.id);
    if (p.end) used.add(p.end.id);
    barriers.push(s);
    connections.push(p);
  }
  return { ends, connections };
}

export function connectBorders(borders: Border[], connections: Connection[], makeId: () => string) {
  let result = identifyLines(borders);
  const toSplit = new Map<number, Connection[]>();
  const bindings = new Map<string, string>();
  const used = new Set(connections.flatMap(p => p.target.line < 0 ? [key(p.from.point)] : [key(p.from.point), key(p.to)]));
  const ends = ["junctionStart", "junctionEnd"] as const;
  const endpoint = (line: Border, field: typeof ends[number]) => line.body[field === "junctionStart" ? 0 : line.body.length - 1];
  for (const line of result) for (const field of ends) {
    const point = endpoint(line, field), id = line[field];
    if (point && id && used.has(key(point))) bindings.set(key(point), id);
  }
  for (const k of used) if (!bindings.has(k)) bindings.set(k, makeId());
  for (const p of connections) {
    if (p.target.line >= 0) {
      const list = toSplit.get(p.target.line) ?? [];
      list.push(p);
      toSplit.set(p.target.line, list);
    }
  }
  for (const [index, list] of [...toSplit].sort(([a], [b]) => b - a)) {
    const line = result[index];
    const original = line.body;
    const targets = [...new Map(list.map(p => [key(p.to), p])).values()].map(({ target, to }) => {
      if (key(original[0]) === key(to) || key(original[original.length - 1]) === key(to)) return undefined;
      const vertex = original.findIndex(point => key(point) === key(to));
      const edge = target.vertex;
      return { to, station: vertex < 0 ? edge + fraction(original[edge], original[edge + 1], to) : vertex };
    }).filter(p => p !== undefined).sort((a, b) => b.station - a.station);
    for (const { to, station } of targets) {
      const edge = Math.floor(station), t = station - edge;
      if (t > 0) {
        const current = result[index];
        const a = current.body[edge], b = current.body[edge + 1];
        result[index] = { ...current, body: replaceEdge(current.body, edge, [to], [fraction(a, b, to)]) };
      }
      result = splitLine(result, index, edge + (t > 0 ? 1 : 0), makeId);
    }
  }
  result = result.map(line => {
    let next = line;
    for (const field of ends) {
      const point = endpoint(line, field), id = point && bindings.get(key(point));
      if (id && line[field] !== id) next = { ...next, [field]: id };
    }
    return next;
  });
  for (const p of connections) result.push({ id: makeId(), typ: "statni", pozn: "Doplněná mezera hranice",
    body: [p.from.point, p.to], junctionStart: bindings.get(key(p.from.point)),
    junctionEnd: p.target.line >= 0 ? bindings.get(key(p.to)) : undefined });
  return result;
}

const signedArea = (ring: Point[]) => ring.reduce((sum, p, i) => sum + cross(p, ring[(i + 1) % ring.length]), 0) / 2;
const inside = (rings: Point[][], p: Point) => rings.reduce((yes, ring) => yes !== ringContains(ring, p), false);
const totalArea = (polygons: MultiPolygon) => polygons.reduce((area, [outer, ...holes]) =>
  area + Math.abs(signedArea(outer)) - holes.reduce((a, ring) => a + Math.abs(signedArea(ring)), 0), 0);
export const territoryArea = (zone: Territory) => territoryRings(zone).reduce((area, ring, _, rings) => {
  const nested = rings.filter(other => ring !== other && ringContains(other, ring[0])).length;
  return area + (nested % 2 ? -1 : 1) * Math.abs(signedArea(ring));
}, 0);
export function contourOffset(before: Territory, after: Territory) {
  const old = territoryRings(before).flatMap(r => segments(r, -1, true));
  if (!old.length) return undefined;
  const distances = territoryRings(after).flatMap(ring => ring.map(p =>
    old.reduce((min, edge) => Math.min(min, distance(p, project(p, edge))), Infinity)));
  return distances.length ? distances.reduce((sum, n) => sum + n, 0) / distances.length : undefined;
}

export function prepareTerritoryRecovery(zones: Territory[], borders: Border[], areas: Area[], places: WorldPlace[]) {
  const { coast, dry, side } = landNetwork(areas);
  const edges = splitEdges([...coast, ...borders.flatMap(b => segments(b.body))]);
  const vertices = new Map<string, { point: Point; next: string[] }>();
  for (const { a, b } of edges) {
    const x = key(a), y = key(b);
    if (x === y) continue;
    for (const [id, other, point] of [[x, y, a], [y, x, b]] as const) {
      if (!vertices.has(id)) vertices.set(id, { point, next: [] });
      const next = vertices.get(id)!.next;
      if (!next.includes(other)) next.push(other);
    }
  }
  for (const { point, next } of vertices.values()) next.sort((a, b) => {
    const u = sub(vertices.get(a)!.point, point), v = sub(vertices.get(b)!.point, point);
    return Math.atan2(u[1], u[0]) - Math.atan2(v[1], v[0]);
  });
  const seen = new Set<string>();
  const rings: { ring: Point[]; sample: Point; area: number }[] = [];
  for (const [from, { next }] of vertices) for (const to of next) {
    const walk: string[] = [];
    let a = from, b = to;
    while (!seen.has(a + "/" + b)) {
      seen.add(a + "/" + b);
      walk.push(a);
      const links = vertices.get(b)!.next;
      [a, b] = [b, links[(links.indexOf(a) + links.length - 1) % links.length]];
    }
    if (walk.length < 3) continue;
    // Remove excursions along dangling edges; a face may touch a vertex twice.
    const stack: string[] = [];
    const positions = new Map<string, number>();
    for (const id of [...walk, walk[0]]) {
      const previous = positions.get(id);
      if (previous === undefined) { positions.set(id, stack.length); stack.push(id); continue; }
      const loop = stack.splice(previous + 1);
      loop.forEach(p => positions.delete(p));
      if (loop.length < 2) continue;
      const ring = [id, ...loop].map(p => vertices.get(p)!.point);
      const area = signedArea(ring);
      const sample = side(segment(ring[0], ring[1]), 1e-5);
      if (Math.abs(area) > epsilon && dry(sample)) rings.push({ ring, sample, area });
    }
  }
  const faces = rings.filter(r => r.area > 0).map(r => ({ ...r, holes: [] as Point[][] }));
  for (const hole of rings.filter(r => r.area < 0)) {
    const owner = faces.filter(f => ringContains(f.ring, hole.sample)).sort((a, b) => a.area - b.area)[0];
    if (owner) owner.holes.push(hole.ring);
  }
  const labels = places.filter(p => p.typ === "zeme" && zones.some(z => z.nazev === p.nazev));
  const old = zones.map(z => {
    const rings = territoryRings(z).filter(r => r.length >= 3);
    return rings.length ? clipping.xor([rings[0]], ...rings.slice(1).map(r => [r])) : [];
  });
  const candidates = zones.map(() => [] as Polygon[]);
  const ambiguous = new Set<number>();
  const skippedFaces: { point: Point; labels: string[]; area: number; reason?: string }[] = [];
  for (const f of faces) {
    const body = [f.ring, ...f.holes];
    const claims = labels.filter(p => inside(body, [p.x, p.y]));
    const owners = [...new Set(claims.map(p => p.nazev))];
    if (owners.length !== 1) {
      skippedFaces.push({ point: f.sample, labels: owners, area: f.area });
      continue;
    }
    const owner = zones.findIndex(z => z.nazev === owners[0]);
    if (claims.length !== 1) ambiguous.add(owner);
    candidates[owner].push(body);
  }
  const merged = candidates.map(faces => faces.length ? clipping.union(faces) : []);
  const assigned = [...candidates];
  const skipped = [...skippedFaces];
  let rebuilt: MultiPolygon[], updated: MultiPolygon[];
  const rejectedTerritories = new Set<number>();
  while (true) {
    rebuilt = assigned.map((faces, i) => faces.length ? merged[i] : []);
    const owned = rebuilt.flat();
    updated = old.map((parts, i) => {
      const fallback = assigned[i].length ? parts.filter(p => !labels.some(label =>
        label.nazev === zones[i].nazev && inside(p, [label.x, label.y]))) : parts;
      const remaining = owned.length && fallback.length ? clipping.difference(fallback, owned) : fallback;
      return [...rebuilt[i], ...remaining];
    });
    const reject = new Set<number>();
    old.forEach((parts, i) => {
      if (rejectedTerritories.has(i)) {
        rebuilt.forEach((result, owner) => {
          if (result.length && totalArea(clipping.intersection(parts, result)) > epsilon) reject.add(owner);
        });
        return;
      }
      const coverage = parts.map(part => ({
        part, area: totalArea([part]), retained: totalArea(clipping.intersection([part], updated[i])),
      }));
      const original = coverage.reduce((sum, part) => sum + part.area, 0);
      const retained = coverage.reduce((sum, part) => sum + part.retained, 0);
      const lowCoverage = retained + epsilon < original * .95;
      const atRisk = coverage.filter(part => part.area > epsilon &&
        (part.retained <= part.area / 2 || lowCoverage && part.retained + epsilon < part.area));
      if (!atRisk.length) return;
      if (assigned[i].length) {
        reject.add(i);
        return;
      }
      rebuilt.forEach((result, owner) => {
        if (result.length && atRisk.some(({ part }) => totalArea(clipping.intersection([part], result)) > epsilon)) reject.add(owner);
      });
    });
    if (!reject.size) break;
    for (const i of reject) {
      rejectedTerritories.add(i);
      for (const face of assigned[i]) skipped.push({ point: face[0][0], labels: [zones[i].nazev],
        area: totalArea([face]), reason: "Obnova by nezachovala 95 % původního území nebo většinu některé jeho části" });
      assigned[i] = [];
    }
  }
  const territories = zones.map((zone, i) => {
    if (rejectedTerritories.has(i) || !assigned[i].length && totalArea(old[i]) - totalArea(updated[i]) < epsilon) return zone;
    return { ...zone, pas: undefined, body: updated[i].flat().map(ring => ring.slice(0, -1)) };
  });
  const baseline = { territories, skipped, rebuilt: assigned.filter(r => r.length).length };
  const basePolygons = updated.map((parts, i) => territories[i] === zones[i] ? old[i] : parts);
  const flagged = [...rejectedTerritories].filter(i => merged[i].length && !ambiguous.has(i));
  const fallback = (parts: MultiPolygon, i: number) => parts.filter(p => !labels.some(label =>
    label.nazev === zones[i].nazev && inside(p, [label.x, label.y])));
  const compose = (selected: ReadonlySet<number>) => {
    const claimed = [...selected].flatMap(i => merged[i]);
    const remaining = basePolygons.map((parts, i) => {
      const keep = selected.has(i) ? fallback(parts, i) : parts;
      return claimed.length && keep.length ? clipping.difference(keep, claimed) : keep;
    });
    for (const i of selected) {
      const other = remaining.flatMap((parts, j) => i === j ? [] : parts);
      const extra = remaining[i].length && other.length ? clipping.difference(remaining[i], other) : remaining[i];
      remaining[i] = extra.length ? clipping.union(merged[i], extra) : merged[i];
    }
    if ([...selected].some(i => remaining.some((parts, j) => i !== j && parts.length &&
        totalArea(clipping.intersection(remaining[i], parts)) > epsilon))) return undefined;
    return remaining;
  };
  const toTerritory = (polygons: MultiPolygon, i: number) => ({
    ...zones[i], pas: undefined, body: polygons.flat().map(ring => ring.slice(0, -1)),
  });
  const numericError = (index: number) => ({
    index, error: "Náhled území se nepodařilo spočítat kvůli nepřesnosti geometrie. Návrh byl vynechán.",
  });
  const composeSelection = (allowed: Set<number>, failed: Set<number>) => {
    if (!allowed.size) return basePolygons;
    try {
      return compose(allowed);
    } catch {
      const working = new Set<number>();
      let result: MultiPolygon[] | undefined = basePolygons;
      for (const index of allowed) {
        try {
          result = compose(new Set([...working, index]));
          working.add(index);
        } catch {
          failed.add(index);
          allowed.delete(index);
        }
      }
      return result;
    }
  };
  let dryLand: MultiPolygon | undefined;
  const inspect = (index: number, trial: MultiPolygon[] | undefined) => {
    if (!trial) return { index };
    const candidate = trial[index];
    const before = totalArea(old[index]), after = totalArea(candidate);
    const retained = totalArea(clipping.intersection(old[index], candidate));
    let remaining = clipping.difference(old[index], candidate);
    const transfers = trial.flatMap((neighbour, i) => {
      if (!remaining.length || !neighbour.length || i === index) return [];
      const area = totalArea(clipping.intersection(remaining, neighbour));
      if (area <= epsilon) return [];
      remaining = clipping.difference(remaining, neighbour);
      return [{ name: zones[i].nazev, area }];
    });
    const fromNeighbours = basePolygons.flatMap((neighbour, i) => {
      if (!neighbour.length || i === index) return [];
      const area = totalArea(clipping.intersection(merged[index], neighbour));
      return area > epsilon ? [{ name: zones[i].nazev, area }] : [];
    });
    dryLand ??= faces.length ? clipping.union(faces.map(f => [f.ring, ...f.holes])) : [];
    // Clip the original first so subtraction fragments aren't intersected with the same coast again.
    const unassigned = remaining.length && dryLand.length
      ? totalArea(clipping.difference(clipping.intersection(old[index], dryLand), ...trial)) : 0;
    const impact = { before, after, coverage: before ? retained / before * 100 : 100,
      unassigned, transfers, fromNeighbours };
    return { index, impact, contour: toTerritory(candidate, index) };
  };
  type Override = ReturnType<typeof inspect> & { error?: string };
  return {
    preview(selected: ReadonlySet<number> = new Set()) {
      const allowed = new Set(flagged.filter(i => selected.has(i)));
      const failed = new Set<number>();
      let result: MultiPolygon[] | undefined, overrides: Override[];
      while (true) {
        result = composeSelection(allowed, failed);
        overrides = flagged.map<Override>(index => {
          if (failed.has(index)) return numericError(index);
          try {
            return inspect(index, allowed.has(index) ? result : compose(new Set([...allowed, index])));
          } catch {
            return numericError(index);
          }
        });
        const rejected = overrides.filter(option => option.error && allowed.delete(option.index));
        if (!rejected.length) break;
        rejected.forEach(option => failed.add(option.index));
      }
      return {
        territories: allowed.size && result ? result.map((parts, i) =>
          allowed.has(i) || Math.abs(totalArea(parts) - totalArea(basePolygons[i])) > epsilon
            ? toTerritory(parts, i) : territories[i]) : territories,
        skipped: result ? skipped.filter(face => !face.reason || !face.labels.some(name =>
          allowed.has(zones.findIndex(zone => zone.nazev === name)))) : skipped,
        rebuilt: baseline.rebuilt + (result ? allowed.size : 0),
        overrides,
      };
    },
    baseline: { territories: baseline.territories, skipped: baseline.skipped, rebuilt: baseline.rebuilt },
  };
}

export function rebuildTerritories(zones: Territory[], borders: Border[], areas: Area[], places: WorldPlace[]) {
  return prepareTerritoryRecovery(zones, borders, areas, places).baseline;
}
