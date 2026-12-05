import type { Border, Point } from "./audit";

export const epsilon = 1e-6;
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function fraction(a: Point, b: Point, p: Point) {
  const x = b[0] - a[0], y = b[1] - a[1];
  return Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x*x + y*y || 1)));
}
export function pointAt(points: Point[], at: number): Point {
  const i = Math.floor(at), a = points[i], b = points[i + 1], t = at - i;
  return !t || !b ? a : [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
export function pathBetween(points: Point[], from: number, to: number): Point[] {
  if (from > to) return pathBetween(points, to, from).reverse();
  const out = [pointAt(points, from)];
  for (let i = Math.floor(from) + 1; i < to; i++) out.push(points[i]);
  if (to > from) out.push(pointAt(points, to));
  return out;
}

type Span = { border: number; start: number; end: number; from: number; to: number };
type FrozenSpan = Pick<Span, "border" | "start" | "end"> & { body: Point[] };
export type BorderSpans = { active: Span[][]; frozen: FrozenSpan[] };
type Source = { body: Point[]; min: number; max: number; map: (index: number) => number };
const recipes = new WeakMap<Point[], Source[]>();

export function derivePath(body: Point[], sources: Source[]) {
  recipes.set(body, sources);
  return body;
}
export function mapPath(body: Point[], original: Point[], map: Source["map"], min = 0, max = original.length - 1) {
  return derivePath(body, [{ body: original, min, max, map }]);
}

export function replaceEdge(original: Point[], edge: number, points: Point[], stations: number[]) {
  const body = [...original.slice(0, edge + 1), ...points, ...original.slice(edge + 1)];
  return mapPath(body, original, index => {
    if (index <= edge) return index;
    if (index >= edge + 1) return index + points.length;
    const t = index - edge, next = stations.findIndex(s => s >= t);
    const slot = next === -1 ? stations.length : next;
    const before = stations[slot - 1] ?? 0, after = stations[slot] ?? 1;
    return edge + slot + (t - before) / (after - before);
  });
}

export function keepVertices(original: Point[], kept: number[]) {
  const body = kept.map(i => original[i]), min = kept[0], max = kept[kept.length - 1];
  return mapPath(body, original, index => {
    const next = kept.findIndex(i => i >= index);
    if (kept[next] === index) return next;
    return next - 1 + fraction(body[next - 1], body[next], pointAt(original, index));
  }, min, max);
}

export function trackBorderSpans(base: Border[], previous: Border[], next: Border[], state?: BorderSpans): BorderSpans {
  const active = state?.active ?? base.map((line, border) =>
    line.body.length < 2 ? [] : [{ border, start: 0, end: line.body.length - 1, from: 0, to: line.body.length - 1 }]);
  const live = new Map(previous.map((line, i) => [line.body, active[i]]));
  const consumed = new Set<Point[]>();
  const resolve = (body: Point[]): Span[] => {
    const direct = live.get(body);
    if (direct) { consumed.add(body); return direct; }
    return (recipes.get(body) ?? []).flatMap(source => resolve(source.body).flatMap(span => {
      const lo = Math.max(source.min, Math.min(span.from, span.to));
      const hi = Math.min(source.max, Math.max(span.from, span.to));
      if (lo >= hi) return [];
      const [from, to] = span.from <= span.to ? [lo, hi] : [hi, lo];
      const order = (i: number) => span.start + (span.end - span.start) * (i - span.from) / (span.to - span.from);
      const mappedFrom = source.map(from), mappedTo = source.map(to);
      if (Math.abs(mappedFrom - mappedTo) < epsilon) return [];
      return [{ ...span, start: order(from), end: order(to), from: mappedFrom, to: mappedTo }];
    }));
  };
  const tracked = next.map(line => resolve(line.body));
  const frozen = (state?.frozen ?? []).concat(previous.flatMap((line, i) => consumed.has(line.body) ? [] :
    active[i].map(span => ({ ...span, body: pathBetween(line.body, span.from, span.to) }))));
  return { active: tracked, frozen };
}

export function projectBorderPaths(base: Border[], current: Border[], state: BorderSpans) {
  const pieces: FrozenSpan[][] = base.map(() => []);
  state.frozen.forEach(span => pieces[span.border].push(span));
  current.forEach((line, i) => state.active[i].forEach(span => {
    pieces[span.border].push({ ...span, body: pathBetween(line.body, span.from, span.to) });
  }));
  return pieces.map(spans => {
    const replacedJoints: Point[] = [];
    const body = spans.sort((a, b) => a.start - b.start).flatMap((span, i) => {
      const fragment = span.body.slice();
      const prior = spans[i - 1], next = spans[i + 1];
      const end = fragment.length - 1;
      if (next && Math.abs(span.end - next.start) < epsilon && distance(fragment[end], next.body[0]) >= epsilon) {
        const original = pointAt(base[span.border].body, span.end);
        replacedJoints.push(original);
        if (distance(fragment[end], original) < epsilon) fragment[end] = next.body[0];
      }
      if (prior && Math.abs(prior.end - span.start) < epsilon) fragment.shift();
      return fragment;
    });
    return { body, replacedJoints };
  });
}
