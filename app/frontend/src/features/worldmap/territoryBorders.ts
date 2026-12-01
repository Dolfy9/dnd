import type { Border, Point, Territory } from "./audit";
import { distance, epsilon, fraction, pathBetween, pointAt } from "./borderSpans";
import type { projectBorderPaths } from "./borderSpans";

type Match = { border: number; from: number; to: number; reversed: boolean };
export type ContourMatches = Match[][][];

function normalizedPath(points: Point[]) {
  const out: Point[] = [];
  for (const point of points) {
    if (out.length && distance(out[out.length - 1], point) < epsilon) continue;
    while (out.length >= 2) {
      const [a, b] = out.slice(-2);
      if (distance(b, pointAt([a, point], fraction(a, point, b))) >= epsilon) break;
      out.pop();
    }
    out.push(point);
  }
  return out;
}

function samePath(a: Point[], b: Point[]) {
  const x = normalizedPath(a), y = normalizedPath(b);
  return x.length === y.length && x.every((point, i) => distance(point, y[i]) < epsilon);
}

function nearest(path: Point[], point: Point) {
  let gap = Infinity, index = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const t = fraction(path[i], path[i + 1], point);
    const d = distance(point, pointAt(path, i + t));
    if (d < gap) { gap = d; index = i + t; }
  }
  return { index, gap };
}

function arc(ring: Point[], from: number, to: number) {
  return pathBetween([...ring, ...ring, ring[0]], from, to >= from ? to : to + ring.length);
}

function score(path: Point[], other: Point[]) {
  let close = 0, total = 0;
  for (let i = 1; i < path.length; i++) {
    const length = distance(path[i - 1], path[i]);
    const samples = Math.max(1, Math.ceil(length / 8));
    for (let j = 0; j < samples; j++) {
      if (nearest(other, pointAt(path, i - 1 + (j + .5) / samples)).gap <= 8) close += length / samples;
    }
    total += length;
  }
  return close / (total || 1);
}

export function matchTerritoryContours(territories: Territory[], borders: Border[]): ContourMatches {
  const names = borders.map(line => /^hranice (.+) \/ (.+?)(?: \(|$)/.exec(line.pozn ?? "")?.slice(1));
  return territories.map(z => (z.body ?? []).map(ring => {
    const loop = [...ring, ring[0]];
    return borders.flatMap<Match>(({ body }, border) => {
      const linked = names[border];
      if (body.length < 2 || (linked && !linked.includes(z.nazev))) return [];
      const first = nearest(loop, body[0]), last = nearest(loop, body[body.length - 1]);
      const maxGap = linked ? 24 : epsilon;
      if (Math.max(first.gap, last.gap) > maxGap) return [];
      const a = first.index % ring.length, b = last.index % ring.length;
      if (Math.abs(a - b) < epsilon) return [];
      const forward = arc(ring, a, b), reverse = arc(ring, b, a).reverse();
      const rating = (path: Point[]) => samePath(path, body) ? 2 : linked ? Math.min(score(path, body), score(body, path)) : 0;
      const f = rating(forward), r = rating(reverse);
      if (Math.max(f, r) < .8 || f === r) return [];
      return f > r ? [{ border, from: a, to: b, reversed: false }] : [{ border, from: b, to: a, reversed: true }];
    });
  }));
}

export function replaceTerritoryContours(territories: Territory[], borders: Border[], paths: ReturnType<typeof projectBorderPaths>, matches: ContourMatches) {
  let changed = false;
  const updated = territories.map((zone, z) => {
    const body = zone.body?.map((ring, r) => {
      const length = ring.length;
      const changes = matches[z][r].flatMap(({ border, from, to, reversed }) => {
        const { body: path, replacedJoints } = paths[border];
        if (!path || path.length < 2 || samePath(borders[border].body, path)) return [];
        const points = normalizedPath(path);
        if (reversed) points.reverse();
        const anchors = arc(ring, from, to).slice(1, -1).map(point => ({ point, ...nearest(points, point) }))
          .filter(({ gap, point }) => gap < epsilon && !replacedJoints.some(joint => distance(joint, point) < epsilon));
        const merged = points.map((point, index) => ({ point, index })).concat(anchors).sort((a, b) => a.index - b.index);
        return [{ from, to, points: merged.map(({ point }) => point) }];
      });
      if (!changes.length) return ring;
      const after = (i: number, start: number) => (i - start + length) % length;
      const inside = (i: number, { from, to }: Match | typeof changes[number]) =>
        after(i, from) > epsilon && after(i, from) < after(to, from) - epsilon;
      const start = changes.find(span => inside(0, span))?.from ?? 0;
      const ordered = changes.sort((a, b) => after(a.from, start) - after(b.from, start));
      const result: Point[] = [];
      const append = (points: Point[]) => points.forEach(p => {
        if (!result.length || distance(result[result.length - 1], p) >= epsilon) result.push(p);
      });
      let end = -Infinity, vertex = Math.ceil(start);
      for (const span of ordered) {
        const from = start + after(span.from, start);
        if (from < end - epsilon) continue;
        while (vertex < from - epsilon) append([ring[vertex++ % length]]);
        append(span.points);
        end = from + after(span.to, span.from);
        vertex = Math.floor(end + epsilon) + 1;
      }
      while (vertex < start + length - epsilon) append([ring[vertex++ % length]]);
      if (result.length > 1 && distance(result[0], result[result.length - 1]) < epsilon) result.pop();
      return result.length >= 3 ? result : ring;
    });
    if (!body?.some((ring, i) => ring !== zone.body?.[i])) return zone;
    changed = true;
    return { ...zone, body };
  });
  return changed ? updated : territories;
}
