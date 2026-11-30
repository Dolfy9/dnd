import { samePoint } from "./audit";
import type { Border, Point, Territory } from "./audit";

export const translate = (line: Point[], [dx, dy]: Point): Point[] =>
  line.map(([x, y]) => [x + dx, y + dy]);
const isRing = (band: Point[] | Point[][]): band is Point[] => typeof band[0]?.[0] === "number";
const namedTerritories = (border: Border) => border.pozn?.match(/^hranice (.+?) \/ (.+?)(?: \(|$)/)?.slice(1) ?? [];
export const associatedBorders = (borders: Border[], name: string) => borders.filter(b => namedTerritories(b).includes(name));

function borderJunctions(borders: Border[]) {
  const endpoints = borders.flatMap((border, line) => {
    const names = namedTerritories(border);
    return names.length ? border.body.map((point, vertex) => ({ line, vertex, point, names }))
      .filter(({ vertex }) => vertex === 0 || vertex === border.body.length - 1) : [];
  });
  const groups: (typeof endpoints)[] = [];
  for (const end of endpoints) {
    const group = [end];
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i].some(other => other.line !== end.line && end.names.some(name => other.names.includes(name))
        && Math.hypot(end.point[0] - other.point[0], end.point[1] - other.point[1]) <= 1)) {
        group.push(...groups[i]);
        groups.splice(i, 1);
      }
    }
    groups.push(group);
  }
  return groups.filter(group => group.length > 1);
}

export function affectedBorders(borders: Border[], name: string) {
  const direct = new Set(associatedBorders(borders, name));
  const affected = new Set(direct);
  for (const group of borderJunctions(borders)) {
    if (group.some(({ line }) => direct.has(borders[line]))) {
      group.forEach(({ line }) => affected.add(borders[line]));
    }
  }
  return borders.filter(border => affected.has(border));
}

export function moveTerritory(item: Territory, offset?: Point): Territory {
  if (!offset) return item;
  return {
    ...item,
    ...(item.body ? { body: item.body.map(ring => translate(ring, offset)) } : {}),
    ...(item.pas ? { pas: item.pas.map(band => isRing(band) ? translate(band, offset) : band.map(ring => translate(ring, offset))) } : {}),
  };
}

function reconnect(body: Point[], start?: Point, end?: Point): Point[] {
  function clip(line: Point[], point: Point) {
    let i = 0;
    for (; i < line.length - 2; i++) {
      const [x, y] = line[i], [nx, ny] = line[i + 1];
      const dx = nx - x, dy = ny - y;
      if ((dx || dy) && !samePoint(point, line[i + 1])
        && (point[0] - nx) * dx + (point[1] - ny) * dy <= 0) break;
    }
    return [point, ...line.slice(i + 1)];
  }
  const fromStart = start ? clip(body, start) : body;
  return end ? clip([...fromStart].reverse(), end).reverse() : fromStart;
}

export function moveBorders(borders: Border[], territories: Territory[], offsets: Record<number, Point>) {
  const moved = new Map(Object.entries(offsets).map(([index, offset]) => [territories[Number(index)]?.nazev, offset]));
  const shifts = borders.map(border => {
    const [first, second] = namedTerritories(border).map(name => moved.get(name));
    if (first && second && !samePoint(first, second)) {
      throw new Error(`Společnou hranici nelze posunout dvěma směry: ${border.pozn}.`);
    }
    return first ?? second;
  });
  const endpoints = new Map<number, { start?: Point; end?: Point }>();
  for (const group of borderJunctions(borders)) {
    const shift = group.map(({ line }) => shifts[line]).find(offset => offset !== undefined);
    if (!shift) continue;
    if (group.some(({ line }) => shifts[line] && !samePoint(shifts[line]!, shift))) {
      throw new Error("Společný uzel hranic nelze posunout dvěma směry.");
    }
    const [x, y] = group.find(end => group.filter(other => samePoint(other.point, end.point)).length > 1)?.point ?? group[0].point;
    for (const { line, vertex } of group) {
      const ends = endpoints.get(line) ?? {};
      ends[vertex === 0 ? "start" : "end"] = [x + shift[0], y + shift[1]];
      endpoints.set(line, ends);
    }
  }
  return borders.map((border, i) => {
    const shift = shifts[i], ends = endpoints.get(i);
    if (!shift && !ends) return border;
    if (!shift) return { ...border, body: reconnect(border.body, ends?.start, ends?.end) };
    const body = translate(border.body, shift);
    if (ends?.start) body[0] = ends.start;
    if (ends?.end) body[body.length - 1] = ends.end;
    return { ...border, body };
  });
}
