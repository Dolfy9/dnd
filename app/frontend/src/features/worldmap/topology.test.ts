// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Border, Point, Territory } from "./audit";
import { applyLineEdit, emptyDraft } from "./draft";
import { alignBaseLines, attachJunction, curveSegment, deleteLine, joinLineEnds, junctions, moveVertex, moveVertexGroup, removeVertices, reverseLine, selectVerticesInBox, simplifyLine, snapPoint, splitLine, validateLines } from "./topology";

const contoursAfter = (territories: Territory[], borders: Border[], edited: Border[]) =>
  applyLineEdit(emptyDraft(), { territories, borders }, "hranice", edited).territoryContours ?? territories;

describe("atlas border topology", () => {
  it("moves selected vertices together, preserving the shared junction and map bounds", () => {
    const a: Border = { body: [[2,2],[4,4],[7,2]], junctionStart: "shared" };
    const b: Border = { body: [[2,2],[0,0]], junctionStart: "shared" };
    const moved = moveVertexGroup([a,b], 0, 0, [1], [9,6], [10,10]);
    expect(moved[0].body).toEqual([[9,6],[4,4],[7,2]]);
    const grouped = moveVertexGroup([a,b], 0, 0, [0,2], [9,6], [10,10]);
    expect(grouped[0].body).toEqual([[5,6],[4,4],[10,6]]);
    expect(grouped[1].body[0]).toEqual([5,6]);
  });

  it("curves one segment through the requested point, without changing its endpoints", () => {
    const line: Border = { body: [[0,0],[8,0],[12,0]], junctionStart: "shared" };
    const next = curveSegment(line, 0, [4,4], [12,12]);
    expect(next.body[4]).toEqual([4,4]);
    expect(next.body[0]).toBe(line.body[0]);
    expect(next.body.slice(-2)).toEqual(line.body.slice(1));
    expect(next.junctionStart).toBe("shared");
  });

  it("keeps surviving borders matched to their base after deletion", () => {
    const a: Border = { body: [[0,0],[6,0]], junctionStart: "orphan" };
    const b: Border = { body: [[0,0],[5,5]], junctionStart: "orphan" };
    const c: Border = { body: [[0,5],[5,0]] };
    const retained = deleteLine([a,b,c], 0);
    expect(retained[0].junctionStart).toBeUndefined();
    expect(alignBaseLines(retained, [a,b,c])).toEqual([b,c]);
    expect(validateLines(retained, alignBaseLines(retained, [a,b,c]), true)).toBeUndefined();
    const territory: Territory = { nazev: "A", body: [[[0,0],[5,5],[7,0]]] };
    expect(contoursAfter([territory], [a,b,c], retained)).toEqual([territory]);
  });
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
    const moved: Point = [endpoint.point[0], endpoint.point[1] - 5];
    const direct = moveVertex(hranice, endpoint.line, endpoint.vertex, moved);
    expect(junctions(direct).get("briria-nolien-sever")?.map(e => e.point))
      .toEqual(junctions(hranice).get("briria-nolien-sever")!.map(() => moved));
    expect(direct.map(b => b.body.length)).toEqual(hranice.map(b => b.body.length));
    expect(validateLines(direct, hranice, true)).toBeUndefined();
    const updated = contoursAfter(zeme, hranice, direct);
    expect(updated.filter((z, i) => z !== zeme[i]).map(z => z.nazev)).toEqual(["Nölien", "Briria"]);
  });

  it("updates both sides of an edited border, including a vertex inside a longer polygon edge", () => {
    const base: Border[] = [{ pozn: "hranice A / B (návrh)", body: [[0,0],[5,0],[10,0]] }];
    const territories: Territory[] = [
      { nazev: "A", body: [[[0,0],[10,0],[10,10],[0,10]]] },
      { nazev: "B", body: [[[10,0],[0,0],[0,-10],[10,-10]]] },
      { nazev: "C", body: [[[0,1],[5,1],[10,1],[5,2]]] },
    ];
    const updated = contoursAfter(territories, base, moveVertex(base, 0, 1, [5,2]));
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

  it("supports box selection, snapping, simplification, reversal and vertex removal", () => {
    const lines: Border[] = [{ id: "a", body: [[0,0],[5,1],[10,0],[15,0]] }, { body: [[10,4],[10,8]] }];
    expect(selectVerticesInBox(lines, [0,-1], [6,2])).toEqual([{ line: 0, vertex: 0 }, { line: 0, vertex: 1 }]);
    expect(snapPoint([9,1], lines, { line: 0, vertex: 0 }, 3)).toEqual([10,0]);
    expect(simplifyLine(lines[0], 2).body).toEqual([[0,0],[15,0]]);
    expect(reverseLine(lines[0]).body).toEqual([[15,0],[10,0],[5,1],[0,0]]);
    expect(removeVertices(lines, [{ line: 0, vertex: 1 }])[0].body).toEqual([[0,0],[10,0],[15,0]]);
  });

  it("splits and joins line ends without losing geometry", () => {
    const line: Border = { id: "route", body: [[0,0],[5,0],[10,0]] };
    const split = splitLine([line], 0, 1, () => "new");
    expect(split.map(x => x.body)).toEqual([[[0,0],[5,0]], [[5,0],[10,0]]]);
    expect(joinLineEnds(split, [0,1], [1,0], () => "joined")[0].body).toEqual([[0,0],[5,0],[10,0]]);
  });

  it("keeps territory geometry unchanged when a border is reversed, split or extended by a join", () => {
    const a: Border = { body: [[0,0],[5,0],[10,0]] };
    const b: Border = { body: [[14,0],[20,0]] };
    const c: Border = { body: [[0,0],[0,10]] };
    const base = [a,b,c];
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[10,0],[10,10],[0,10]]] }];
    const split = splitLine(base, 0, 1, () => "piece");
    expect(alignBaseLines(split, base)).toEqual([a,undefined,b,c]);
    const joined = joinLineEnds(base, [0,2], [1,0], () => "joined");
    expect(alignBaseLines(joined, base)).toEqual([c,a]);
    expect(joined[1].body).toEqual([[0,0],[5,0],[10,0],[14,0],[20,0]]);
    expect(applyLineEdit(emptyDraft(), { territories, borders: base }, "hranice", split).territoryContours).toBeUndefined();
    for (const edited of [[reverseLine(a),b,c], joined]) {
      expect(contoursAfter(territories, base, edited)).toBe(territories);
    }
  });

  it("moves territory contours when a free border end is deleted rather than split", () => {
    const border: Border = { body: [[0,0],[5,0],[10,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[10,0],[10,10],[0,10]]] }];
    for (const vertex of [0, 2]) {
      const shortened = removeVertices([border], [{ line: 0, vertex }]);
      const updated = contoursAfter(territories, [border], shortened);
      expect(updated[0].body?.[0][vertex === 0 ? 0 : 1]).toEqual([5,0]);
    }
  });

  it("replaces both oriented contour spans with a curved border", () => {
    const border: Border = { body: [[0,0],[8,0]] };
    const territories: Territory[] = [
      { nazev: "A", body: [[[0,0],[8,0],[8,10],[0,10]]] },
      { nazev: "B", body: [[[8,0],[0,0],[0,-10],[8,-10]]] },
    ];
    const curved = curveSegment(border, 0, [4,4], [20,20]);
    const updated = contoursAfter(territories, [border], [curved]);
    expect(updated[0].body?.[0]).toEqual([...curved.body, [8,10],[0,10]]);
    expect(updated[1].body?.[0]).toEqual([[...curved.body].reverse(), [[0,-10],[8,-10]]].flat());
  });

  it.each([
    ["simplifying", (line: Border) => [simplifyLine(line)]],
    ["deleting an interior vertex from", (line: Border) => removeVertices([line], [{ line: 0, vertex: 1 }])],
  ] as const)("follows the new line geometry after %s a bent border", (_, edit) => {
    const border: Border = { body: [[0,0],[5,1],[10,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[...border.body, [10,10],[0,10]]] }];
    expect(contoursAfter(territories, [border], edit(border))[0].body?.[0]).toEqual([[0,0],[10,0],[10,10],[0,10]]);
  });

  it("moves the new free end without leaving any of the deleted span in the contour", () => {
    const border: Border = { body: [[0,0],[5,0],[10,0],[15,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[15,0],[15,10],[0,10]]] }];
    const source = { borders: [border], territories };
    const shortened = removeVertices(source.borders, [{ line: 0, vertex: 3 }]);
    const draft = applyLineEdit(emptyDraft(), source, "hranice", shortened);
    const moved = moveVertex(shortened, 0, 2, [10,3]);
    expect(applyLineEdit(draft, source, "hranice", moved).territoryContours?.[0].body?.[0])
      .toEqual([[0,0],[5,0],[10,3],[15,10],[0,10]]);
  });

  it("does not leave contour changes after returning a vertex to its original position", () => {
    const border: Border = { pozn: "hranice A / B", body: [[0,0],[5,0],[10,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[10,0],[10,10],[0,10]]] }];
    const source = { territories, borders: [border] };
    const moved = moveVertex(source.borders, 0, 1, [5,2]);
    const draft = applyLineEdit(emptyDraft(), source, "hranice", moved);
    expect(draft.territoryContours?.[0].body?.[0]).toContainEqual([5,2]);
    const returned = applyLineEdit(draft, source, "hranice", moveVertex(moved, 0, 1, [5,0]));
    expect(returned.territoryContours).toBeUndefined();
  });

  it("keeps the displacement of a joined vertex removed by shape-preserving simplification", () => {
    const a: Border = { pozn: "hranice A / B", junctionEnd: "joint", body: [[0,0],[4,0],[8,1]] };
    const b: Border = { pozn: a.pozn, junctionStart: "joint", body: [[8,1],[12,0],[16,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[4,0],[8,1],[12,0],[16,0],[16,10],[0,10]]] }];
    const source = { territories, borders: [a,b] };
    const moved = moveVertex(source.borders, 0, 2, [9,0]);
    const draft = applyLineEdit(emptyDraft(), source, "hranice", moved);
    expect(draft.territoryContours?.[0].body?.[0][2]).toEqual([9,0]);
    const joined = joinLineEnds(moved, [0,2], [1,0], () => "join");
    const joinedDraft = applyLineEdit(draft, source, "hranice", joined);
    const simplified = simplifyLine(joined[0], 0);
    expect(simplified.body).toEqual([[0,0],[16,0]]);
    expect(joinedDraft.territoryContours).toEqual(draft.territoryContours);
    expect(applyLineEdit(joinedDraft, source, "hranice", [simplified]).territoryContours).toEqual(draft.territoryContours);
  });

  it.each([
    ["reverse", reverseLine<Border>],
    ["type", (line: Border) => ({ ...line, typ: "statni" })],
    ["width", (line: Border) => ({ ...line, sirka: 4 })],
    ["dash", (line: Border) => ({ ...line, carkovana: true })],
  ])("preserves the contour of an already moved border on %s", (_, edit) => {
    const border: Border = { body: [[0,0],[5,0],[10,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[5,0],[10,0],[10,10],[0,10]]] }];
    const source = { territories, borders: [border] };
    const moved = moveVertex(source.borders, 0, 1, [5,2]);
    const draft = applyLineEdit(emptyDraft(), source, "hranice", moved);
    expect(draft.territoryContours?.[0].body?.[0][1]).toEqual([5,2]);
    expect(applyLineEdit(draft, source, "hranice", [edit(moved[0])]).territoryContours).toEqual(draft.territoryContours);
  });

  it("preserves the full contour when splitting an already moved border beside an unmoved span", () => {
    const border: Border = { pozn: "hranice A / B", body: [[0,0],[8,0],[10,0],[10,3],[0,3]] };
    const territories: Territory[] = [{ nazev: "A", body: [border.body] }];
    const source = { territories, borders: [border] };
    const moved = moveVertex(source.borders, 0, 0, [0,1]);
    const draft = applyLineEdit(emptyDraft(), source, "hranice", moved);
    expect(draft.territoryContours?.[0].body?.[0][0]).toEqual([0,1]);
    const pieces = splitLine(moved, 0, 2, () => "piece");
    const split = applyLineEdit(draft, source, "hranice", pieces);
    expect(split.territoryContours).toEqual(draft.territoryContours);
    const movedPiece = moveVertex(pieces, 1, 0, [11,0]);
    const afterMove = applyLineEdit(split, source, "hranice", movedPiece);
    expect(afterMove.territoryContours?.[0].body?.[0][2]).toEqual([11,0]);
    const reverted = moveVertex(movedPiece, 1, 0, [10,0]);
    expect(applyLineEdit(afterMove, source, "hranice", reverted).territoryContours).toEqual(draft.territoryContours);
  });

  it("keeps territory contours when a newly split line piece is deleted", () => {
    const border: Border = { body: [[0,0],[5,0],[10,0],[15,0]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[15,0],[15,10],[0,10]]] }];
    const source = { territories, borders: [border] };
    const pieces = splitLine(source.borders, 0, 2, () => "piece");
    const draft = applyLineEdit(emptyDraft(), source, "hranice", pieces);
    const kept = deleteLine(pieces, 1);
    expect(kept[0].body).toEqual([[0,0],[5,0],[10,0]]);
    const deleted = applyLineEdit(draft, source, "hranice", kept);
    expect(deleted.territoryContours).toBeUndefined();
    const trimmed = applyLineEdit(emptyDraft(), source, "hranice",
      removeVertices(source.borders, [{ line: 0, vertex: 3 }]));
    expect(trimmed.geometry?.hranice?.[0].body).toEqual(kept[0].body);
    expect(trimmed.territoryContours?.[0].body?.[0][1]).toEqual([10,0]);
    const trimmedPiece = applyLineEdit(deleted, source, "hranice",
      removeVertices(kept, [{ line: 0, vertex: 0 }]));
    expect(trimmedPiece.territoryContours?.[0].body?.[0].slice(0, 2)).toEqual([[5,0],[15,0]]);
  });

  it("does not infer a territory boundary from a nearby drawn line, even after reopening the map", () => {
    const border: Border = { id: "drawn", body: [[0,2],[5,2],[10,2]] };
    const territories: Territory[] = [{ nazev: "A", body: [[[0,0],[5,0],[10,0],[10,-10],[0,-10]]] }];
    const source = { territories, borders: [] };
    const drawn = applyLineEdit(emptyDraft(), source, "hranice", [border]);
    const moved = moveVertex([border], 0, 1, [5,3]);
    expect(applyLineEdit(drawn, source, "hranice", moved).territoryContours).toBeUndefined();
    const reopened = { ...source, borders: [border] };
    expect(applyLineEdit(emptyDraft(), reopened, "hranice", moved).territoryContours).toBeUndefined();
  });

  it("keeps the outer shared nodes after joining reversed ends", () => {
    const a: Border = { body: [[5,0],[0,0]], junctionEnd: "west" };
    const b: Border = { body: [[10,0],[5,0]], junctionStart: "east" };
    const c: Border = { body: [[0,0],[0,5]], junctionStart: "west" };
    const d: Border = { body: [[10,0],[10,5]], junctionStart: "east" };
    const joined = joinLineEnds([a,b,c,d], [0,0], [1,1], () => "join");
    expect(joined[2]).toMatchObject({ junctionStart: "west", junctionEnd: "east", body: [[0,0],[5,0],[10,0]] });
    expect(moveVertex(joined, 0, 0, [0,1])[2].body[0]).toEqual([0,1]);
    expect(moveVertex(joined, 1, 0, [10,1])[2].body[2]).toEqual([10,1]);
  });

  it("leaves the original draft untouched when a junction still has another branch", () => {
    const lines: Border[] = [
      { body: [[0,0],[5,0]], junctionEnd: "node" },
      { body: [[5,0],[10,0]], junctionStart: "node" },
      { body: [[5,0],[5,5]], junctionStart: "node" },
    ];
    expect(joinLineEnds(lines, [0,1], [1,0], () => "invalid")).toBe(lines);
  });
});
