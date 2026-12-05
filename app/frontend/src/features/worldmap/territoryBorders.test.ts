// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ringContains, territoryAt, validateTerritoryContours, type Border, type Point, type Territory } from "./audit";
import { applyLineEdit, emptyDraft } from "./draft";
import { matchTerritoryContours } from "./territoryBorders";
import { moveVertex, validateLines } from "./topology";

const { hranice: borders, zeme: territories } = JSON.parse(
  readFileSync(new URL("../../../../../11_Mapy/svet.json", import.meta.url), "utf8"),
) as { hranice: Border[]; zeme: Territory[] };
const source = { borders, territories };
const matches = matchTerritoryContours(territories, borders);
const edit = (lines: Border[]) => applyLineEdit(emptyDraft(), source, "hranice", lines, matches).territoryContours!;
const zone = (name: string, list = territories) => list.find(z => z.nazev === name)!;

describe("Montelien territory contours", () => {
  it("keeps Mönohen’s contour and membership unchanged far from a local Khearaz border edit", () => {
    const point: Point = [1603.5,485.5];
    const before = zone("Mönohen").body![0];
    const after = zone("Mönohen", edit(moveVertex(borders, 45, 90, [1474,608]))).body![0];
    expect(after).toContainEqual([1474,608]);
    expect(after).toContainEqual([1604,486]);
    expect(ringContains(after, point)).toBe(ringContains(before, point));
  });

  it("keeps both edited Laertmund borders when their contour spans overlap", () => {
    const first: Point = [1224,1219], second: Point = [1226,1238];
    let lines = borders;
    for (const vertex of [57, 58, 59]) lines = moveVertex(lines, 53, vertex, first);
    lines = moveVertex(lines, 52, 0, second);
    const after = zone("Laertmund", edit(lines)).body![0];
    expect(after).toContainEqual(first);
    expect(after).toContainEqual(second);
  });

  it("updates both Mönohen and Banerbo along the shared part without replacing Mönohen’s unmatched coast", () => {
    const moved: Point = [1635,434];
    const edited = edit(moveVertex(borders, 50, 55, moved));
    const monohen = zone("Mönohen", edited).body!;
    expect(monohen[0]).toContainEqual(moved);
    expect(zone("Banerbo", edited).body![0]).toContainEqual(moved);
    const original = zone("Mönohen").body!;
    for (const point of original[0].slice(182, 236)) expect(monohen[0]).toContainEqual(point);
    expect(monohen.slice(1)).toEqual(original.slice(1));
  });

  it("picks Mönohen instead of Banerbo when a selected point changes territory in the preview", () => {
    const point: Point = [1631,429];
    const preview = edit(moveVertex(borders, 50, 55, [1631,421]));
    expect(territoryAt(territories, point)?.nazev).toBe("Banerbo");
    expect(territoryAt(preview, point)?.nazev).toBe("Mönohen");
  });

  it("expands coincident Khearaz anchors after a one-pixel move so the edited contour does not cross itself", () => {
    const point: Point = [1603,485];
    const lines = moveVertex(borders, 45, 307, point);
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
