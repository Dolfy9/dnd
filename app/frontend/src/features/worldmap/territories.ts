import { samePoint } from "./audit";
import type { Border, Point, Territory } from "./audit";

export const translate = (line: Point[], [dx, dy]: Point): Point[] =>
  line.map(([x, y]) => [x + dx, y + dy]);
const isRing = (band: Point[] | Point[][]): band is Point[] => typeof band[0]?.[0] === "number";
const namedTerritories = (border: Border) => border.pozn?.match(/^hranice (.+?) \/ (.+?)(?: \(|$)/)?.slice(1) ?? [];
export const associatedBorders = (borders: Border[], name: string) => borders.filter(b => namedTerritories(b).includes(name));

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
  return borders.map(border => {
    const [first, second] = namedTerritories(border).map(name => moved.get(name));
    if (first && second && !samePoint(first, second)) {
      throw new Error(`Společnou hranici nelze posunout dvěma směry: ${border.pozn}.`);
    }
    const offset = first ?? second;
    return offset ? { ...border, body: translate(border.body, offset) } : border;
  });
}
