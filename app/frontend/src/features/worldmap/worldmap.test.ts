import { beforeEach, describe, expect, it, vi } from "vitest";
import { correctionTarget, nearestPoint } from "./audit";
import type { Correction } from "./audit";
import { addStep, applyPosition, baseSignature, emptyDraft, newHistory, redo, restoreDraft, undo } from "./draft";

vi.mock("leaflet", () => ({ default: {} }));
import { placeKind, placeLabels } from "./places";

describe("world markers", () => {
  const p = { nazev: "Město", typ: "mesto", x: 0, y: 0, jistota: "kanon" };
  it("distinguishes capitals, ports, castles and settlements", () => {
    expect(placeKind({ ...p, hlavni_mesto: true })).toBe("capital");
    expect(placeKind({ ...p, pozn: "významný přístav" })).toBe("port");
    expect(placeKind({ ...p, nazev: "Pevnost Orden" })).toBe("castle");
    expect(placeKind({ ...p, typ: "sidlo" })).toBe("village");
  });
  it("keeps the highest-priority label adjacent and refuses an overflowing label", () => {
    const center = { x: 40, y: 15, w: 33, h: 20, radius: 6 };
    const layout = placeLabels([{ ...center, id: 1, priority: 2 }, { ...center, id: 2, priority: 6 },
      { ...center, id: 3, w: 90, priority: 20 }], [[34, 9, 46, 21]], 92, 31);
    expect([...layout]).toEqual([[2, [50, 5, 83, 25]]]);
  });
});

describe("map audit suggestions", () => {
  it("chooses by Euclidean distance rather than the first occupied square ring", () => {
    expect(nearestPoint(10, 10, 30, 30, (x, y) => (x === 13 && y === 13) || (x === 14 && y === 10))).toEqual([14, 10]);
    expect(nearestPoint(2, 2, 5, 5, () => false)).toBeUndefined();
  });
});

describe("local world editor history", () => {
  const cache = new Map<string, string>();
  beforeEach(() => {
    cache.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => cache.get(key) });
  });
  it("can undo and redo an applied coordinate proposal without changing its source", () => {
    const before = emptyDraft();
    const after = applyPosition(before, 8, [10, 15], [11, 16]);
    const state = addStep(newHistory(before), after);
    expect(before.positions).toEqual({});
    expect(undo(state).current).toEqual(before);
    expect(redo(undo(state)).current.positions[8]).toEqual([11, 16]);
    expect(applyPosition(after, 8, [10, 15], [10, 15])).toEqual(before);
  });
  it("does not apply a saved draft to reordered or modified source records", () => {
    const signature = baseSignature([1, 2]);
    const draft = applyPosition(emptyDraft(), 1, [5, 7], [6, 7]);
    cache.set("atlas", JSON.stringify({ signature, draft }));
    expect(restoreDraft("atlas", signature)).toEqual(draft);
    expect(restoreDraft("atlas", baseSignature([2, 1]))).toEqual(emptyDraft());
  });
  it("reverts only the matching approved illustration in an undoable draft", () => {
    const entry: Correction = { vrstva: "symboly", typ: "pristav", nazev: "Přístaviště",
      puvodni: [10, 5], nova: [11, 5], duvod: "Kotva ve vodě", vzdalenost: 1 };
    const other = { typ: entry.typ, pozn: entry.nazev, x: 20, y: 5 };
    const applied = { ...other, x: 11 };
    expect(correctionTarget(entry, [other, applied, applied], entry.nova)).toBe(-1);
    expect(correctionTarget(entry, [other], entry.nova)).toBe(-1);
    const index = correctionTarget(entry, [other, applied], entry.nova);
    expect(index).toBe(1);
    const history = addStep(newHistory(), applyPosition(emptyDraft(), index, entry.nova, entry.puvodni, "symbols"));
    expect(history.current.positions).toEqual({});
    expect(history.current.symbols).toEqual({ 1: [10, 5] });
    expect(redo(undo(history)).current.symbols).toEqual({ 1: [10, 5] });
    expect(applied.x).toBe(11);
  });
});
