import type { Border, Point, Territory } from "./audit";

type Shift = { from: Point; to: Point; start: Point; end: Point };
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const interpolate = (a: Point, b: Point, t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
function fraction(a: Point, b: Point, p: Point) {
  const x = b[0] - a[0], y = b[1] - a[1];
  return Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x*x + y*y || 1)));
}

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

export function updateTerritoryBorders(territories: Territory[], base: Border[], mapped: Point[][]) {
  const lines = base.map((line, i) => {
    const shifts = line.body.slice(1).map((to, j) => ({ from: line.body[j], to, start: mapped[i][j], end: mapped[i][j + 1] }));
    const names = /^hranice (.+) \/ (.+?)(?: \(|$)/.exec(line.pozn ?? "")?.slice(1);
    return { names, shifts };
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
      return moved.length ? rings(ring, shifts, moved) : ring;
    });
    if (!body?.some((ring, i) => ring !== z.body?.[i])) return z;
    changed = true;
    return { ...z, body };
  });
  return changed ? updated : territories;
}
