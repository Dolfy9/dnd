import { samePoint, type Border, type Point } from "./audit";
import { lineId } from "./topology";

export type LineEdit = "vertices" | "reverse" | { split: [number, number] } |
  { join: [[number, number], [number, number]] };
type Part = { base: Point[]; body: Point[]; line?: string; from: number; to: number };
export type BorderTracks = Record<string, Part[]>;

const span = (body: Point[], from: number, to: number) =>
  from <= to ? body.slice(from, to + 1) : body.slice(to, from + 1).reverse();

function splitBase(base: Point[], body: Point[], at: number): [Point[], Point[]] {
  const exact = base.findIndex((p, i) => i > 0 && i < base.length - 1 && samePoint(p, body[at]));
  const index = exact !== -1 ? exact : base.length === body.length ? at : undefined;
  if (index !== undefined) return [base.slice(0, index + 1), base.slice(index)];
  const lengths = (points: Point[]) => points.slice(1).reduce<number[]>((out, p, i) => {
    out.push(out[i] + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    return out;
  }, [0]);
  const old = lengths(base), current = lengths(body), total = current[current.length - 1];
  const distance = (total ? current[at] / total : at / (body.length - 1)) * old[old.length - 1];
  const end = old.findIndex((d, i) => i > 0 && d >= distance);
  const a = base[end - 1], b = base[end], fraction = (distance - old[end - 1]) / (old[end] - old[end - 1] || 1);
  const point: Point = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
  return [[...base.slice(0, end), point], [point, ...base.slice(end)]];
}

export function editBorderTracks(source: Border[], previous: Border[], next: Border[], existing: BorderTracks, kind?: LineEdit) {
  const before = new Map(previous.map((line, i) => [lineId(line, i), line]));
  const after = new Map(next.map((line, i) => [lineId(line, i), line]));
  const tracks = { ...existing };
  source.forEach((line, i) => {
    const id = lineId(line, i);
    if (id in tracks || before.get(id) === after.get(id) || !before.has(id)) return;
    tracks[id] = [{ base: line.body, body: line.body, line: id, from: 0, to: line.body.length - 1 }];
  });

  for (const [id, parts] of Object.entries(tracks)) {
    tracks[id] = parts.flatMap(part => {
      if (!part.line) return [part];
      const old = before.get(part.line);
      if (!old) return [part];
      if (typeof kind === "object" && "split" in kind) {
        const [index, at] = kind.split;
        if (part.line === lineId(previous[index], index)) {
          const right = lineId(next[index + 1], index + 1);
          if (part.from <= at && part.to <= at) return [part];
          if (part.from >= at && part.to >= at) return [{ ...part, line: right, from: part.from - at, to: part.to - at }];
          const cut = Math.abs(at - part.from);
          const [baseFirst, baseLast] = splitBase(part.base, part.body, cut);
          return part.from < part.to
            ? [{ ...part, base: baseFirst, body: part.body.slice(0, cut + 1), to: at },
              { ...part, base: baseLast, body: part.body.slice(cut), line: right, from: 0, to: part.to - at }]
            : [{ ...part, base: baseFirst, body: part.body.slice(0, cut + 1), line: right, from: part.from - at, to: 0 },
              { ...part, base: baseLast, body: part.body.slice(cut), from: at }];
        }
      }
      if (typeof kind === "object" && "join" in kind) {
        const [[a, av], [b, bv]] = kind.join;
        const left = previous[a].body, right = previous[b].body;
        if (part.line === lineId(previous[a], a) || part.line === lineId(previous[b], b)) {
          const first = part.line === lineId(previous[a], a);
          const offset = first ? 0 : left.length - (samePoint(left[av], right[bv]) ? 1 : 0);
          const backwards = first ? av === 0 : bv === right.length - 1;
          const last = (first ? left : right).length - 1;
          const index = (i: number) => offset + (backwards ? last - i : i);
          return [{ ...part, line: lineId(next[next.length - 1], next.length - 1), from: index(part.from), to: index(part.to) }];
        }
      }

      const current = after.get(part.line);
      if (!current) return [{ ...part, line: undefined }];
      if (current.body === old.body) return [part];
      if (kind === "reverse") return [{ ...part, from: old.body.length - 1 - part.from, to: old.body.length - 1 - part.to }];
      if (kind !== "vertices") return [part];
      const index = (i: number) => {
        if (old.body.length === current.body.length || i === 0) return i;
        if (i === old.body.length - 1) return current.body.length - 1;
        const exact = current.body.findIndex(p => samePoint(p, old.body[i]));
        return exact !== -1 ? exact : Math.round(i * (current.body.length - 1) / (old.body.length - 1));
      };
      const from = index(part.from), to = index(part.to);
      return [{ ...part, from, to, body: span(current.body, from, to) }];
    });
  }
  return tracks;
}
