import { samePoint } from "./audit";
import type { Border, Point, Territory } from "./audit";
import { junctions, reconnectEndpoint } from "./topology";

export const translate = (line: Point[], [dx, dy]: Point): Point[] =>
  line.map(([x, y]) => [x + dx, y + dy]);
const isRing = (band: Point[] | Point[][]): band is Point[] => typeof band[0]?.[0] === "number";
const namedTerritories = (border: Border) => border.pozn?.match(/^hranice (.+?) \/ (.+?)(?: \(|$)/)?.slice(1) ?? [];
export const associatedBorders = (borders: Border[], name: string) => borders.filter(b => namedTerritories(b).includes(name));

export function affectedBorders(borders: Border[], name: string) {
  const direct = new Set(associatedBorders(borders, name));
  const affected = new Set(direct);
  for (const group of junctions(borders).values()) {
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
  for (const group of junctions(borders).values()) {
    const shift = group.map(({ line }) => shifts[line]).find(offset => offset !== undefined);
    if (!shift) continue;
    if (group.some(({ line }) => shifts[line] && !samePoint(shifts[line]!, shift))) {
      throw new Error("Společný uzel hranic nelze posunout dvěma směry.");
    }
    const [x, y] = group[0].point;
    for (const { line, vertex } of group) {
      const ends = endpoints.get(line) ?? {};
      ends[vertex === 0 ? "start" : "end"] = [x + shift[0], y + shift[1]];
      endpoints.set(line, ends);
    }
  }
  const translated = borders.map((border, i) => {
    const shift = shifts[i], ends = endpoints.get(i);
    if (!shift) return border;
    const body = translate(border.body, shift);
    if (ends?.start) body[0] = ends.start;
    if (ends?.end) body[body.length - 1] = ends.end;
    return { ...border, body };
  });
  return translated.map((border, i) => {
    const ends = endpoints.get(i);
    if (!ends || shifts[i]) return border;
    const siblings = translated.filter((other, j) => shifts[j] && (
      (border.junctionStart && [other.junctionStart, other.junctionEnd].includes(border.junctionStart)) ||
      (border.junctionEnd && [other.junctionStart, other.junctionEnd].includes(border.junctionEnd))));
    const fromStart = ends.start ? reconnectEndpoint(border.body, ends.start, siblings) : border.body;
    return { ...border, body: ends.end ? reconnectEndpoint([...fromStart].reverse(), ends.end, siblings).reverse() : fromStart };
  });
}
