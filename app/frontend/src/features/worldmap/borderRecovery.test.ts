import { describe, expect, it, vi } from "vitest";
import clipping, { type MultiPolygon, type Polygon } from "polygon-clipping";
import { territoryAt, territoryRings, type Area, type Border, type Territory, type WorldGeometry } from "./audit";
import { connectBorders, findBorderGaps, prepareTerritoryRecovery, rebuildTerritories } from "./borderRecovery";
import { addStep, applyLineEdit, applyTerritoryRecovery, newHistory, territoryRecoveryIssue, undo } from "./draft";
import type { WorldPlace } from "./places";
import { recoveryClipping } from "./recoveryClipping";
import { alignBaseLines, moveVertex, validateLines } from "./topology";
import atlas from "../../../../../11_Mapy/svet.json";
import labels from "../../../../../11_Mapy/mista.json";

const coast: Area[] = [{ typ: "pevnina", body: [[0, 0], [100, 0], [100, 100], [0, 100]] }];
const borders: Border[] = [
  { body: [[50, 0], [50, 30]], pozn: "hranice Levá / Pravá" },
  { body: [[50, 70], [50, 100]], pozn: "hranice Levá / Pravá" },
];
const zones: Territory[] = [
  { nazev: "Levá", body: [[[0, 0], [48, 0], [48, 100], [0, 100]], [[110, 0], [120, 0], [115, 10]]] },
  { nazev: "Pravá", body: [[[48, 0], [100, 0], [100, 100], [48, 100]]] },
];
const places: WorldPlace[] = [
  { nazev: "Levá", typ: "zeme", jistota: "kanon", x: 30, y: 40 },
  { nazev: "Pravá", typ: "zeme", jistota: "kanon", x: 70, y: 60 },
];
const accept = (input: Border[]) => {
  let id = 0;
  return connectBorders(input, findBorderGaps(input, coast).connections, () => `test-${++id}`);
};

describe("border recovery", () => {
  it("keeps the default safe and previews outgoing land transfers and unassigned land before opt-in", () => {
    const existing: Territory[] = [
      { nazev: "Levá", body: [[[0, 0], [75, 0], [75, 100], [0, 100]]] },
      { nazev: "Pravá", body: [[[60, 0], [100, 0], [100, 50], [60, 50]]] },
    ];
    const recovery = prepareTerritoryRecovery(existing, accept(borders), coast, places.slice(0, 1));
    const preview = recovery.preview();
    expect(preview.territories[0]).toBe(existing[0]);
    expect(preview.overrides[0]).toMatchObject({ index: 0, impact: {
      before: 7500, after: 5000, coverage: 5000 / 7500 * 100,
      transfers: [{ name: "Pravá", area: 750 }], unassigned: 1750,
    } });
    const selected = recovery.preview(new Set([0]));
    expect(territoryAt(selected.territories, [49, 70])?.nazev).toBe("Levá");
    expect(territoryAt(selected.territories, [65, 20])?.nazev).toBe("Pravá");
    expect(territoryAt(selected.territories, [55, 70])).toBeUndefined();
    expect(recovery.preview().territories[0]).toBe(existing[0]);
  });

  it("only opts into a single-label face and resolves incoming transfers without overlapping its neighbour", () => {
    const existing: Territory[] = [
      { nazev: "Levá", body: [[[0, 0], [40, 0], [40, 100], [0, 100]]] },
      { nazev: "Pravá", body: [[[40, 0], [100, 0], [100, 100], [40, 100]]] },
    ];
    const recovery = prepareTerritoryRecovery(existing, accept(borders), coast, places.slice(0, 1));
    expect(recovery.preview().overrides[0]).toMatchObject({ index: 0, impact: {
      coverage: 100, fromNeighbours: [{ name: "Pravá", area: 1000 }], unassigned: 0,
    } });
    const { territories } = recovery.preview(new Set([0]));
    expect(territoryAt(territories, [45, 50])?.nazev).toBe("Levá");
    expect(territoryAt(territories.slice(1), [45, 50])).toBeUndefined();
    expect(territoryAt(territories.slice(1), [55, 50])?.nazev).toBe("Pravá");
    const ambiguous = prepareTerritoryRecovery(existing, borders, coast, places).preview(new Set([0]));
    expect(ambiguous.overrides).toEqual([]);
    expect(ambiguous.territories).toEqual(existing);
  });

  it("reports unassigned dry land when the discarded contour has nearly coincident coastal edges", () => {
    const shore: Area = { typ: "pevnina", body: [
      [1380, 650], [1410, 650], [1410, 680], [1403, 687], [1390, 693], [1380, 696],
    ] };
    const existing: Territory[] = [{ nazev: "Khearaz", body: [[
      [1380, 650], [1410, 650], [1410, 701], [1408, 687], [1404, 688], [1401, 690],
      [1398, 689], [1395, 691], [1389, 693], [1380, 711],
    ]] }];
    const lines: Border[] = [{ body: [[1402, 650], [1402, 709]] }];
    const recovery = prepareTerritoryRecovery(existing, lines, [shore], [
      { nazev: "Khearaz", typ: "zeme", jistota: "kanon", x: 1380.25, y: 665 },
    ]);
    const preview = recovery.preview();
    expect(preview.territories[0]).toBe(existing[0]);
    expect(preview.overrides[0]?.impact?.unassigned).toBeCloseTo(271.73077, 5);
    const applied = recovery.preview(new Set([0]));
    expect(territoryAt(applied.territories, [1405, 670])).toBeUndefined();
    expect(territoryAt(applied.territories, [1390, 670])?.nazev).toBe("Khearaz");
  });

  it("keeps Zairam and flags incomplete coverage after accepting all default atlas proposals", () => {
    const { hranice, pevnina, zeme } = atlas as unknown as Required<WorldGeometry>;
    const proposals = findBorderGaps(hranice, pevnina).connections;
    let id = 0;
    const next = connectBorders(hranice, proposals, () => `test-${++id}`);
    expect(validateLines(next, alignBaseLines(next, hranice), true)).toBeUndefined();
    const result = rebuildTerritories(zeme, next, pevnina, labels.mista.map(({ nazev, typ, x, y }) => ({ nazev, typ, x, y, jistota: "kanon" })));
    const index = zeme.findIndex(z => z.nazev === "Zairam");
    expect(result.territories[index]).toBe(zeme[index]);
    expect(result.skipped).toContainEqual(expect.objectContaining({ labels: ["Zairam"], reason: expect.stringContaining("95 %") }));
  });

  it("retries an actual ring reconstruction failure on nearly coincident coastal segments", () => {
    const sliver: Polygon = [[[1392.6, 691.8], [1396.5000000000002, 689.9999999999998], [1395, 691], [1392.6, 691.8]]];
    const shore: Polygon = [[[1470, 690], [1403, 687], [1390, 693], [103, 68]]];
    expect(() => clipping.difference(sliver, shore)).toThrow("Unable to complete output ring");
    const result = recoveryClipping.difference(sliver, shore);
    expect(result).toHaveLength(1);
    expect(result[0][0]).toContainEqual([1395, 691]);
    expect(result[0][0]).toContainEqual([1396.5, 690]);
  });

  it("skips only the override whose preview cannot be computed after all precision retries", () => {
    const shift = (body: Border["body"]): Border["body"] => body.map(([x, y]) => [x + 200, y]);
    const shores = [coast[0], { ...coast[0], body: shift(coast[0].body) }];
    const existing = shores.map(({ body }, i) => ({ nazev: places[i].nazev, body: [body] }));
    const lines: Border[] = [{ body: [[50, 0], [50, 100]] }, { body: [[250, 0], [250, 100]] }];
    const recovery = prepareTerritoryRecovery(existing, lines, shores, [places[0], { ...places[1], x: 230 }]);
    expect(recovery.preview().overrides.map(option => option.impact?.unassigned)).toEqual([5000, 5000]);
    const difference = clipping.difference;
    const spy = vi.spyOn(clipping, "difference").mockImplementation((source, ...others) => {
      if (others.length === 2 && (source as MultiPolygon)[0][0][0][0] < 100) {
        throw new Error("Unable to complete output ring");
      }
      return difference(source, ...others);
    });
    try {
      const preview = recovery.preview(new Set([0, 1]));
      expect(preview.overrides[0]).toMatchObject({ index: 0, error: expect.stringContaining("Návrh byl vynechán") });
      expect(preview.overrides[1]).toMatchObject({ index: 1, impact: { unassigned: 5000 } });
      expect(preview.rebuilt).toBe(1);
      expect(preview.territories[0]).toBe(existing[0]);
      expect(territoryAt(preview.territories, [275, 50])).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("flags the rebuilt territory if it would lose a small component despite high total coverage", () => {
    const island: Area = { typ: "ostrov", body: [[105, 30], [108, 30], [108, 33], [105, 33]] };
    const small = [[106, 30], [109, 30], [109, 33], [106, 33]] as Border["body"];
    const existing: Territory[] = [
      { nazev: "Levá", body: [[[0, 0], [50, 0], [50, 100], [0, 100]], small] },
      { nazev: "Pravá", body: [[[50, 0], [100, 0], [100, 100], [50, 100]]] },
    ];
    const result = rebuildTerritories(existing, accept(borders), [...coast, island], [
      ...places, { ...places[1], x: 107, y: 31 },
    ]);
    expect(territoryAt(result.territories, [107, 31])?.nazev).toBe("Levá");
    expect(result.skipped.some(face => face.labels.includes("Pravá") && face.reason)).toBe(true);
  });
  it("proposes a bridge between open ends, then creates a connected editable boundary", () => {
    const gaps = findBorderGaps(borders, coast);
    expect(gaps.ends.map(e => e.point)).toEqual([[50, 30], [50, 70]]);
    expect(gaps.connections).toHaveLength(1);
    const next = accept(borders);
    expect(next[2].body).toEqual([[50, 30], [50, 70]]);
    expect(next[2].junctionStart).toBe(next[0].junctionEnd);
    expect(next[2].junctionEnd).toBe(next[1].junctionStart);
    expect(validateLines(next, alignBaseLines(next, borders), true)).toBeUndefined();
    expect(findBorderGaps(next, coast).ends).toHaveLength(0);
    expect(borders[0].junctionEnd).toBeUndefined();
  });

  it("splits a target border at multiple accepted connections and moves all three ends of a node together", () => {
    const original: Border[] = [
      { body: [[0, 25], [40, 25]] }, { body: [[0, 75], [40, 75]] },
      { body: [[50, 0], [50, 100]], pozn: "Cíl" },
    ];
    const next = accept(original);
    expect(next.filter(l => l.pozn === "Cíl").map(l => l.body)).toEqual([
      [[50, 0], [50, 25]], [[50, 25], [50, 75]], [[50, 75], [50, 100]],
    ]);
    expect(validateLines(next, alignBaseLines(next, original), true)).toBeUndefined();
    const moved = moveVertex(next, 2, 1, [52, 25]);
    expect(moved[3].body[0]).toEqual([52, 25]);
    expect(moved.find(l => l.body[0][0] === 40 && l.body[0][1] === 25)?.body[1]).toEqual([52, 25]);
    expect(validateLines(moved, alignBaseLines(moved, next), true)).toBeUndefined();
  });

  it("does not claim a face with two labels, but follows a closed border with distinct owners", () => {
    const open = rebuildTerritories(zones, borders, coast, places);
    expect(open.rebuilt).toBe(0);
    expect(open.skipped[0].labels).toEqual(["Levá", "Pravá"]);
    expect(open.territories).toEqual(zones);
    const closed = rebuildTerritories(zones, accept(borders), coast, places);
    expect(closed.rebuilt).toBe(2);
    expect(territoryAt(closed.territories, [49, 50])?.nazev).toBe("Levá");
    expect(territoryAt(closed.territories, [52, 50])?.nazev).toBe("Pravá");
    expect(territoryAt(closed.territories, [115, 2])?.nazev).toBe("Levá");
  });

  it("clips ownership conflicts with a legacy contour and keeps its unlabelled component", () => {
    const result = rebuildTerritories(zones, accept(borders), coast, places.slice(0, 1));
    expect(result.rebuilt).toBe(1);
    expect(result.skipped).toHaveLength(1);
    expect(territoryAt(result.territories.slice(1), [49, 50])).toBeUndefined();
    expect(territoryAt(result.territories.slice(1), [52, 50])?.nazev).toBe("Pravá");
    expect(territoryRings(result.territories[0])).toHaveLength(2);
  });

  it("records one undoable draft operation and keeps the rebuilt shape during later style edits", () => {
    const source = { borders, territories: zones };
    const next = accept(borders);
    const result = rebuildTerritories(zones, next, coast, places);
    const history = newHistory();
    const applied = applyTerritoryRecovery(history.current, next, result.territories);
    expect(undo(addStep(history, applied)).current).toBe(history.current);
    const styled = applyLineEdit(applied, source, "hranice", [...next.slice(0, 2), { ...next[2], sirka: 4 }]);
    expect(styled.territoryContours).toBe(result.territories);
  });

  it("blocks saving after a water brush stroke until the contours have been rebuilt again", () => {
    const next = accept(borders);
    const signature = rebuildTerritories(zones, next, coast, places);
    const applied = applyTerritoryRecovery(newHistory().current, next, signature.territories, coast);
    const water: Area = { typ: "jezero", stetec: true, body: [[19, 19], [23, 19], [23, 23], [19, 23]] };
    const changed = [...coast, water];
    const painted = { ...applied, geometry: { ...applied.geometry, pevnina: changed } };
    expect(territoryRecoveryIssue(applied, coast)).toBeUndefined();
    expect(territoryRecoveryIssue(painted, changed)).toContain("Pobřeží nebo voda");
    const rebuilt = rebuildTerritories(signature.territories, next, changed, places);
    expect(territoryAt(rebuilt.territories, [20, 20])).toBeUndefined();
    expect(territoryRecoveryIssue(applyTerritoryRecovery(painted, next, rebuilt.territories, changed), changed)).toBeUndefined();
  });
});
