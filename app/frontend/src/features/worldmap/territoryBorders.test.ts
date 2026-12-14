// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ringContains, samePoint, territoryAt, validateTerritoryContours, type Border, type Point, type Territory } from "./audit";
import { applyLineEdit, emptyDraft } from "./draft";
import { matchTerritoryContours } from "./territoryBorders";
import { junctions, moveVertex, validateLines } from "./topology";

const { hranice: borders, zeme: territories } = JSON.parse(
  readFileSync(new URL("../../../../../11_Mapy/svet.json", import.meta.url), "utf8"),
) as { hranice: Border[]; zeme: Territory[] };
const source = { borders, territories };
const matches = matchTerritoryContours(territories, borders);
const edit = (lines: Border[]) => applyLineEdit(emptyDraft(), source, "hranice", lines, matches).territoryContours!;
const zone = (name: string, list = territories) => list.find(z => z.nazev === name)!;
const borderIndex = (name: string) => borders.findIndex(l => l.pozn?.includes(name));
const nearestVertex = (line: Border, [x, y]: Point) => line.body.reduce((best, p, i) =>
  Math.hypot(p[0] - x, p[1] - y) < Math.hypot(line.body[best][0] - x, line.body[best][1] - y) ? i : best, 0);
const endCoincidentRun = (line: Border) => {
  const last = line.body[line.body.length - 1];
  let first = line.body.length - 1;
  while (first > 0 && samePoint(line.body[first - 1], last)) first--;
  return line.body.map((_, i) => i).slice(first);
};

describe("Montelien territory contours", () => {
  it("keeps Mönohen’s contour and membership unchanged far from a local Khearaz border edit", () => {
    const point: Point = [1603.5,485.5];
    const i = borderIndex("hranice Khearaz / Mönohen"), vertex = nearestVertex(borders[i], [1474,612]);
    const before = zone("Mönohen").body![0];
    const after = zone("Mönohen", edit(moveVertex(borders, i, vertex, [1474,608]))).body![0];
    expect(after).toContainEqual([1474,608]);
    expect(after).toContainEqual(junctions(borders).get("khearaz-monohen-banerbo")![0].point);
    expect(ringContains(after, point)).toBe(ringContains(before, point));
  });

  it("keeps both edited Laertmund borders when their contour spans overlap", () => {
    const first: Point = [1224,1219], second: Point = [1226,1238];
    const jizni = borderIndex("hranice Laertmund / Svobodné Jižní ostrovy");
    const tali = borderIndex("hranice Laertmund / Tali");
    let lines = borders;
    for (const vertex of endCoincidentRun(borders[jizni])) lines = moveVertex(lines, jizni, vertex, first);
    lines = moveVertex(lines, tali, nearestVertex(borders[tali], second), second);
    const after = zone("Laertmund", edit(lines)).body![0];
    expect(after).toContainEqual(first);
    expect(after).toContainEqual(second);
  });

  it("updates both Mönohen and Banerbo along the shared part without replacing Mönohen’s unmatched coast", () => {
    const moved: Point = [1635,434];
    const i = borderIndex("hranice Mönohen / Banerbo"), vertex = nearestVertex(borders[i], moved);
    const edited = edit(moveVertex(borders, i, vertex, moved));
    const monohen = zone("Mönohen", edited).body!;
    expect(monohen[0]).toContainEqual(moved);
    expect(zone("Banerbo", edited).body![0]).toContainEqual(moved);
    const original = zone("Mönohen").body!;
    const length = original[0].length;
    const covered = matches[territories.indexOf(zone("Mönohen"))][0]
      .flatMap(({ from, to }) => {
        const start = Math.floor(Math.min(from, to)), end = Math.ceil(Math.max(from, to));
        return Array.from({ length: end - start + 1 }, (_, k) => (start + k) % length);
      });
    for (const [k, point] of original[0].entries()) {
      if (!covered.includes(k)) expect(monohen[0]).toContainEqual(point);
    }
    expect(monohen.slice(1)).toEqual(original.slice(1));
  });

  it("picks Mönohen instead of Banerbo when a selected point changes territory in the preview", () => {
    const point: Point = [1631,429];
    const i = borderIndex("hranice Mönohen / Banerbo"), vertex = nearestVertex(borders[i], [1631,437]);
    const preview = edit(moveVertex(borders, i, vertex, [1631,421]));
    expect(territoryAt(territories, point)?.nazev).toBe("Banerbo");
    expect(territoryAt(preview, point)?.nazev).toBe("Mönohen");
  });

  it("expands coincident Khearaz anchors after a one-pixel move so the edited contour does not cross itself", () => {
    const point: Point = [1603,485];
    const endpoint = junctions(borders).get("khearaz-monohen-banerbo")![0];
    const lines = moveVertex(borders, endpoint.line, endpoint.vertex, point);
    expect(validateLines(lines, borders, true)).toBeUndefined();
    const edited = edit(lines);
    const ring = zone("Khearaz", edited).body![0];
    expect(ring).toContainEqual(point);
    expect(validateTerritoryContours(edited, territories)).toBeUndefined();
  });

  it("rejects a self-intersecting territory contour, including an intersection with the closing edge", () => {
    const original: Territory = { nazev: "Khearaz", body: [[[0,0],[5,0],[5,5],[0,5]]] };
    const broken: Territory = { ...original, body: [[[0,0],[5,0],[-1,3],[0,5]]] };
    expect(validateTerritoryContours([broken], [original])).toContain("Khearaz");
  });
});
