// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Border, Territory } from "./audit";
import { updateTerritoryBorders } from "./territoryBorders";
import { attachJunction, junctions, moveVertex, validateLines } from "./topology";

describe("atlas border topology", () => {
  it("moves shared vertices by ID and never moves a coincident unlinked endpoint", () => {
    const a: Border = { body: [[0,0],[4,0]] }, b: Border = { body: [[4,0],[7,1]] };
    const nearby: Border = { body: [[4,0],[5,-2]] };
    const joined = attachJunction([a,b,nearby], [0,1], [1,0], () => "junction");
    const moved = moveVertex(joined, 1, 0, [3,2]);
    expect(moved[0].body[1]).toEqual([3,2]);
    expect(moved[1].body[0]).toEqual([3,2]);
    expect(moved[2].body).toEqual(nearby.body);
    expect(validateLines(moved, joined, true)).toBeUndefined();
    const wrong = [moved[0], { ...moved[1], body: b.body }, moved[2]];
    expect(validateLines(wrong, joined, true)).toContain("Rozpojený uzel");
  });

  it("rejects new crossings but not unrelated legacy crossings", () => {
    const a: Border = { body: [[0,0],[4,4]] }, b: Border = { body: [[0,4],[4,0]] };
    const original = [a,b];
    expect(validateLines(original, original, true)).toBeUndefined();
    expect(validateLines([{ body: [[0,0],[2,2],[4,4]] }, b], original, true)).toBeUndefined();
    expect(validateLines([{ body: [[1,0],[5,4]] }, { body: [[1,4],[5,0]] }], original, true)).toBeUndefined();
    expect(validateLines([{ body: [[0,0],[2,3],[4,4],[5,0]] }, { body: [[0,2],[6,2]] }],
      [{ body: [[0,0],[2,3],[4,4],[5,4]] }, { body: [[0,2],[6,2]] }], true)).toContain("Křížení");
    expect(validateLines(original, [a, { body: [[0,5],[4,5]] }], true)).toContain("Křížení");
  });

  it("keeps every neighbouring vertex when a bridge endpoint passes it", () => {
    const bridge: Border = { typ: "most", body: [[0,0],[2,0],[4,0],[6,0]] };
    expect(moveVertex([bridge], 0, 0, [3,1])[0].body).toEqual([[3,1],[2,0],[4,0],[6,0]]);
    expect(moveVertex([bridge], 0, 3, [3,1])[0].body).toEqual([[0,0],[2,0],[4,0],[3,1]]);
  });

  it("moves the Briria junction five pixels north without crossing Nölien–Divoký Sever", () => {
    const { hranice, zeme } = JSON.parse(readFileSync(new URL("../../../../../11_Mapy/svet.json", import.meta.url), "utf8")) as
      { hranice: Border[]; zeme: Territory[] };
    const endpoint = junctions(hranice).get("briria-nolien-sever")![0];
    const direct = moveVertex(hranice, endpoint.line, endpoint.vertex, [940,601]);
    expect(junctions(direct).get("briria-nolien-sever")?.map(e => e.point)).toEqual([[940,601],[940,601],[940,601]]);
    expect(direct.map(b => b.body.length)).toEqual(hranice.map(b => b.body.length));
    expect(validateLines(direct, hranice, true)).toBeUndefined();
    const updated = updateTerritoryBorders(zeme, hranice, direct);
    expect(updated.filter((z, i) => z !== zeme[i]).map(z => z.nazev)).toEqual(["Nölien", "Briria", "Divoký Sever"]);
  });

  it("updates both sides of an edited border, including a vertex inside a longer polygon edge", () => {
    const base: Border[] = [{ pozn: "hranice A / B (návrh)", body: [[0,0],[5,0],[10,0]] }];
    const territories: Territory[] = [
      { nazev: "A", body: [[[0,0],[10,0],[10,10],[0,10]]] },
      { nazev: "B", body: [[[10,0],[0,0],[0,-10],[10,-10]]] },
      { nazev: "C", body: [[[0,1],[5,1],[10,1],[5,2]]] },
    ];
    const updated = updateTerritoryBorders(territories, base, moveVertex(base, 0, 1, [5,2]));
    expect(updated[0].body?.[0]).toEqual([[0,0],[5,2],[10,0],[10,10],[0,10]]);
    expect(updated[1].body?.[0]).toEqual([[10,0],[5,2],[0,0],[0,-10],[10,-10]]);
    expect(updated[2]).toBe(territories[2]);
  });

  it("distinguishes crossing at shared interior vertices from touching", () => {
    const a: Border = { body: [[0,2],[2,2],[4,2]] };
    const crossing: Border = { body: [[2,0],[2,2],[2,4]] };
    const touching: Border = { body: [[1,0],[2,2],[3,0]] };
    expect(validateLines([a, crossing], [a, touching], true)).toContain("Křížení");
    expect(validateLines([a, touching], [a, crossing], true)).toBeUndefined();
    expect(validateLines([a, crossing], [{ body: [[0,2],[4,2]] }, { body: [[2,0],[2,4]] }], true)).toBeUndefined();
  });
});
