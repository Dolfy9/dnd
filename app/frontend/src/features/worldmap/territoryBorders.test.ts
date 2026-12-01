// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ringContains, type Border, type Point, type Territory } from "./audit";
import { applyLineEdit, emptyDraft } from "./draft";
import { matchTerritoryContours } from "./territoryBorders";
import { moveVertex } from "./topology";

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
});
