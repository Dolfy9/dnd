import { samePoint, type Border, type Point, type Territory } from "./audit";
import { alignBaseLines } from "./topology";

type Shift = { from: Point; to: Point; start: Point; end: Point };
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const interpolate = (a: Point, b: Point, t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
function fraction(a: Point, b: Point, p: Point) {
  const x = b[0] - a[0], y = b[1] - a[1];
  return Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x*x + y*y || 1)));
}

const rangeStart = (long: Point[], short: Point[]) => long.findIndex((p, start) =>
  start + short.length <= long.length && samePoint(p, short[0]) &&
  short.every((q, i) => samePoint(q, long[start + i])));
const contains = (long: Point[], short: Point[]) => rangeStart(long, short) !== -1;

function sharesEdge(ring: Point[], shifts: Shift[]) {
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length], length = distance(a, b);
    if (length <= 1e-6) return false;
    const x = (b[0] - a[0]) / length, y = (b[1] - a[1]) / length;
    return shifts.some(({ from, to }) => {
      const offset = (p: Point) => Math.abs((p[0] - a[0]) * y - (p[1] - a[1]) * x);
      if (offset(from) > 1e-6 || offset(to) > 1e-6) return false;
      return Math.abs(fraction(a, b, from) - fraction(a, b, to)) * length > 1e-6;
    });
  });
}

function borderShifts(base: Point[], next: Point[]): Shift[] {
  if (base === next || base.length < 2 || next.length < 2) return [];
  const reversed = [...next].reverse();
  if (contains(next, base) || contains(reversed, base)) return [];
  const forwardStart = rangeStart(base, next), reverseStart = rangeStart(base, reversed);
  if (forwardStart !== -1 || reverseStart !== -1) {
    const first = forwardStart !== -1 ? forwardStart : reverseStart;
    const retained = forwardStart !== -1 ? next : reversed;
    const at = (i: number) => retained[Math.max(0, Math.min(i - first, retained.length - 1))];
    return base.slice(1).map((to, i) => ({ from: base[i], to, start: at(i), end: at(i + 1) }));
  }
  const last = next.length - 1, baseLast = base.length - 1;
  if (distance(base[0], next[last]) + distance(base[baseLast], next[0]) <
      distance(base[0], next[0]) + distance(base[baseLast], next[last])) next = reversed;
  const nextIndices = new Map<string, number[]>();
  for (let i = 1; i < next.length - 1; i++) {
    const key = next[i].join(",");
    const indices = nextIndices.get(key) ?? [];
    indices.push(i);
    nextIndices.set(key, indices);
  }
  const anchors = [[0, 0]];
  let prior = 0;
  for (let i = 1; i < base.length - 1; i++) {
    const match = nextIndices.get(base[i].join(","))?.find(j => j > prior);
    if (match !== undefined) { anchors.push([i, match]); prior = match; }
  }
  anchors.push([base.length - 1, next.length - 1]);
  const shifts: Shift[] = [];
  for (let i = 1; i < anchors.length; i++) {
    const [a, b] = anchors[i - 1], [c, d] = anchors[i];
    if (c - a === d - b) {
      for (let j = a; j < c; j++) {
        const from = base[j], to = base[j+1], start = next[b+j-a], end = next[b+j-a+1];
        shifts.push({ from, to, start, end });
      }
    } else {
      const old = base.slice(a, c + 1), line = next.slice(b, d + 1);
      const lengths = (points: Point[]) => points.reduce<number[]>((out, p, j) => {
        out.push(j ? out[j-1] + distance(points[j-1], p) : 0);
        return out;
      }, []);
      const oldLengths = lengths(old), newLengths = lengths(line);
      const length = oldLengths[oldLengths.length - 1], newLength = newLengths[newLengths.length - 1];
      if (!length || !newLength) continue;
      // Sample both polylines at each vertex's relative distance between unchanged anchors.
      const marks = [...new Set([...oldLengths.map(v => v / length), ...newLengths.map(v => v / newLength)])].sort((x, y) => x - y);
      const sample = (points: Point[], distances: number[], total: number, t: number) => {
        const at = t * total, j = distances.findIndex(v => v >= at);
        if (j <= 0) return points[j === 0 ? 0 : points.length - 1];
        return interpolate(points[j-1], points[j], (at - distances[j-1]) / (distances[j] - distances[j-1]));
      };
      for (let j = 1; j < marks.length; j++) shifts.push({
        from: sample(old, oldLengths, length, marks[j-1]), to: sample(old, oldLengths, length, marks[j]),
        start: sample(line, newLengths, newLength, marks[j-1]), end: sample(line, newLengths, newLength, marks[j]),
      });
    }
  }
  return shifts;
}

export function updateTerritoryBorders(territories: Territory[], base: Border[], edited: Border[]) {
  if (base === edited) return territories;
  const aligned = alignBaseLines(edited, base);
  const lines = edited.flatMap((next, i) => {
    const line = aligned[i];
    if (!line) return [];
    const shifts = borderShifts(line.body, next.body);
    if (!shifts.some(s => distance(s.from, s.start) > 1e-6 || distance(s.to, s.end) > 1e-6)) return [];
    const names = /^hranice (.+) \/ (.+?)(?: \(|$)/.exec(line.pozn ?? "")?.slice(1);
    return [{ names, shifts }];
  });
  if (!lines.length) return territories;
  // Obrysy území a střednice hranic byly vyhlazeny nezávisle.
  const tolerance = 6;
  const rings = (ring: Point[], shifts: Shift[], moved: Shift[]) => {
    let changed = false;
    const out = ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const inserts = new Map<number, Point>();
      let nearest = tolerance, mapped = p;
      for (const s of shifts) {
        const t = fraction(s.from, s.to, p), old = interpolate(s.from, s.to, t), gap = distance(p, old);
        if (gap < nearest) {
          const next = interpolate(s.start, s.end, t);
          mapped = [p[0] + next[0] - old[0], p[1] + next[1] - old[1]];
          nearest = gap;
        }
      }
      for (const s of moved) {
        for (const [before, after] of [[s.from, s.start], [s.to, s.end]]) {
          if (distance(before, after) <= 1e-6) continue;
          const t = fraction(p, q, before);
          if (t > 0 && t < 1 && distance(before, interpolate(p, q, t)) <= 1e-6) inserts.set(t, after);
        }
      }
      if (distance(p, mapped) > 1e-6 || inserts.size) {
        changed = true;
        return [mapped, ...[...inserts].sort(([a], [b]) => a - b).map(([, point]) => point)];
      }
      return [p];
    });
    return changed ? out : ring;
  };
  let changed = false;
  const updated = territories.map(z => {
    const body = z.body?.map(ring => {
      const shifts = lines.flatMap(l => (l.names ? l.names.includes(z.nazev) : sharesEdge(ring, l.shifts)) ? l.shifts : []);
      if (!shifts.length) return ring;
      const moved = shifts.filter(s => distance(s.from, s.start) > 1e-6 || distance(s.to, s.end) > 1e-6);
      return rings(ring, shifts, moved);
    });
    if (!body?.some((ring, i) => ring !== z.body?.[i])) return z;
    changed = true;
    return { ...z, body };
  });
  return changed ? updated : territories;
}
