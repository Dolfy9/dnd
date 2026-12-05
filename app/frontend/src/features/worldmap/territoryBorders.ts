import { samePoint, type Border, type Point, type Territory } from "./audit";
import { distance, epsilon, fraction, pathBetween, pointAt } from "./borderSpans";
import type { projectBorderPaths } from "./borderSpans";

type Match = { border: number; from: number; to: number; reversed: boolean; first?: number; last?: number };
export type ContourMatches = Match[][][];
type Change = { from: number; to: number; points: Point[] };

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

function unchangedVertices(base: Point[], edited: Point[]) {
  const lengths = Array.from({ length: base.length + 1 }, () => new Uint32Array(edited.length + 1));
  for (let i = base.length - 1; i >= 0; i--) {
    for (let j = edited.length - 1; j >= 0; j--) {
      lengths[i][j] = samePoint(base[i], edited[j]) ? lengths[i+1][j+1] + 1 : Math.max(lengths[i+1][j], lengths[i][j+1]);
    }
  }
  const kept: [number, number][] = [[-1,-1]];
  let i = 0, j = 0;
  while (i < base.length && j < edited.length) {
    if (samePoint(base[i], edited[j])) kept.push([i++, j++]);
    else if (lengths[i+1][j] >= lengths[i][j+1]) i++;
    else j++;
  }
  return [...kept, [base.length, edited.length] as [number, number]];
}

function localChanges(ring: Point[], original: Point[], edited: Point[], { from, to, reversed, first = 0, last = original.length - 1 }: Match, replacedJoints: Point[]): Change[] {
  const base = reversed ? [...original].reverse() : original;
  const path = reversed ? [...edited].reverse() : edited;
  const lo = reversed ? base.length - 1 - last : first;
  const hi = reversed ? base.length - 1 - first : last;
  const loop = [...ring, ...ring, ring[0]], length = ring.length;
  const limit = to < from ? to + length : to;
  const contour = pathBetween(loop, from, limit);
  const stations = [from, ...Array.from({ length: Math.max(0, Math.ceil(limit) - Math.floor(from) - 1) }, (_, i) => Math.floor(from) + 1 + i), limit];
  const locate = (v: number) => {
    if (v <= lo) return from;
    if (v >= hi) return limit;
    const { index } = nearest(contour, base[v]);
    const start = Math.floor(index), t = index - start;
    return stations[start] + (t ? t * (stations[start + 1] - stations[start]) : 0);
  };
  let prior = from;
  const kept = unchangedVertices(base, path).map(([baseIndex, pathIndex]) => {
    prior = Math.max(prior, locate(baseIndex));
    return { baseIndex, pathIndex, station: prior };
  });
  const distinct = (a: number, b: number) => {
    const start = kept[a].station, end = kept[b].station;
    return end - start > epsilon && distance(pointAt(loop, start), pointAt(loop, end)) > epsilon;
  };
  const ranges: { left: number; right: number }[] = [];
  for (let left = 0; left < kept.length - 1; left++) {
    let l = left, r = left + 1;
    const { baseIndex: a, pathIndex: p } = kept[l], { baseIndex: b, pathIndex: q } = kept[r];
    if (b <= lo || a >= hi || samePath(base.slice(Math.max(a, 0), b + 1), path.slice(Math.max(p, 0), q + 1))) continue;
    if (!distinct(l, r)) {
      while (l > 0 && !distinct(l - 1, r)) l--;
      while (r < kept.length - 1 && !distinct(l, r + 1)) r++;
      if (l > 0) l--;
      else if (r < kept.length - 1) r++;
    }
    if (!distinct(l, r)) continue;
    while (ranges.length && l <= ranges[ranges.length - 1].right) {
      const previous = ranges.pop()!;
      l = Math.min(previous.left, l);
      r = Math.max(previous.right, r);
    }
    ranges.push({ left: l, right: r });
  }
  return ranges.flatMap(({ left, right }) => {
    const { baseIndex: a, pathIndex: p, station: start } = kept[left];
    const { baseIndex: b, pathIndex: q, station: end } = kept[right];
    const next = path.slice(Math.max(p, 0), q + 1);
    const interpolate = (station: number) => {
      const first = Math.max(a, 0), last = Math.min(b, base.length - 1);
      return (station - first) / (last - first || 1) * (next.length - 1);
    };
    if (!next.length) return [];
    const points = normalizedPath(pathBetween(next,
      a < lo && lo > 0 ? interpolate(lo) : 0,
      b > hi && hi < base.length - 1 ? interpolate(hi) : next.length - 1));
    if (!points.length) return [];
    const anchors = pathBetween(loop, start, end).slice(1, -1).map(point => ({ point, ...nearest(points, point) }))
      .filter(({ gap, point }) => gap < epsilon && !replacedJoints.some(joint => distance(joint, point) < epsilon));
    const merged = points.map((point, index) => ({ point, index })).concat(anchors).sort((a, b) => a.index - b.index);
    return [{ from: start % length, to: end % length, points: merged.map(({ point }) => point) }];
  });
}

const namedBorderTolerance = 8;

function score(path: Point[], other: Point[]) {
  let close = 0, total = 0;
  for (let i = 1; i < path.length; i++) {
    const length = distance(path[i - 1], path[i]);
    const samples = Math.max(1, Math.ceil(length / namedBorderTolerance));
    for (let j = 0; j < samples; j++) {
      if (nearest(other, pointAt(path, i - 1 + (j + .5) / samples)).gap <= namedBorderTolerance) close += length / samples;
    }
    total += length;
  }
  return close / (total || 1);
}

function partialMatches(ring: Point[], loop: Point[], body: Point[], border: number): Match[] {
  const projected = body.map(point => nearest(loop, point));
  const matches: Match[] = [];
  let run: Match | undefined;
  for (let i = 1; i < body.length; i++) {
    if (samePoint(body[i - 1], body[i])) continue;
    const a = projected[i - 1].index % ring.length, b = projected[i].index % ring.length;
    const edge = [body[i - 1], body[i]];
    const usable = Math.max(projected[i - 1].gap, projected[i].gap) <= namedBorderTolerance;
    const f = usable && a !== b ? score(arc(ring, a, b), edge) : 0;
    const r = usable && a !== b ? score(arc(ring, b, a), edge) : 0;
    if (Math.max(f, r) < .8 || f === r) {
      run = undefined;
      continue;
    }
    const reversed = r > f;
    if (run?.reversed === reversed && (reversed ? run.from === a : run.to === a)) {
      run.last = i;
      if (reversed) run.from = b; else run.to = b;
    } else {
      run = { border, from: reversed ? b : a, to: reversed ? a : b, reversed, first: i - 1, last: i };
      matches.push(run);
    }
  }
  return matches;
}

export function matchTerritoryContours(territories: Territory[], borders: Border[]): ContourMatches {
  const names = borders.map(line => /^hranice (.+) \/ (.+?)(?: \(|$)/.exec(line.pozn ?? "")?.slice(1));
  return territories.map(z => (z.body ?? []).map(ring => {
    const loop = [...ring, ring[0]];
    return borders.flatMap<Match>(({ body }, border) => {
      const linked = names[border];
      if (ring.length < 3 || body.length < 2 || (linked && !linked.includes(z.nazev))) return [];
      const partial = () => linked ? partialMatches(ring, loop, body, border) : [];
      const first = nearest(loop, body[0]), last = nearest(loop, body[body.length - 1]);
      const maxGap = linked ? 24 : epsilon;
      if (Math.max(first.gap, last.gap) > maxGap) return partial();
      const a = first.index % ring.length, b = last.index % ring.length;
      if (Math.abs(a - b) < epsilon) return partial();
      const forward = arc(ring, a, b), reverse = arc(ring, b, a).reverse();
      const rating = (path: Point[]) => samePath(path, body) ? 2 : linked ? Math.min(score(path, body), score(body, path)) : 0;
      const f = rating(forward), r = rating(reverse);
      if (Math.max(f, r) < .8 || f === r) return partial();
      return f > r ? [{ border, from: a, to: b, reversed: false }] : [{ border, from: b, to: a, reversed: true }];
    });
  }));
}

export function replaceTerritoryContours(territories: Territory[], borders: Border[], paths: ReturnType<typeof projectBorderPaths>, matches: ContourMatches) {
  let changed = false;
  const updated = territories.map((zone, z) => {
    const body = zone.body?.map((ring, r) => {
      const length = ring.length;
      const changes = matches[z][r].flatMap(match => {
        const { border } = match;
        const { body: path, replacedJoints } = paths[border];
        if (!path || path.length < 2 || samePath(borders[border].body, path)) return [];
        return localChanges(ring, borders[border].body, path, match, replacedJoints);
      });
      if (!changes.length) return ring;
      const after = (i: number, start: number) => (i - start + length) % length;
      const inside = (i: number, { from, to }: Change) =>
        after(i, from) > epsilon && after(i, from) < after(to, from) - epsilon;
      const start = [0, ...changes.map(span => span.from)].find(i => !changes.some(span => inside(i, span))) ?? 0;
      const ordered = changes.sort((a, b) => after(a.from, start) - after(b.from, start));
      const result: Point[] = [];
      const append = (points: Point[]) => points.forEach(p => {
        if (!result.length || distance(result[result.length - 1], p) >= epsilon) result.push(p);
      });
      let end = -Infinity, vertex = Math.ceil(start);
      for (const span of ordered) {
        const from = start + after(span.from, start);
        while (vertex < from - epsilon) append([ring[vertex++ % length]]);
        append(span.points);
        end = Math.max(end, from + after(span.to, span.from));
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
