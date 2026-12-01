import { beforeEach, describe, expect, it, vi } from "vitest";
import { correctionTarget, nearestPoint, ringContains } from "./audit";
import type { Border, Correction } from "./audit";
import { addStep, applyLineEdit, applyPosition, applyTerritoryRecovery, baseSignature, emptyDraft, newHistory, persistDraft, redo, restoreDraft, serializeDraft, undo } from "./draft";
import { removeVertices } from "./topology";

vi.mock("leaflet", () => ({ default: {} }));
import { placeKind, placeLabels, placeVisibleAtZoom } from "./places";

describe("world markers", () => {
  const p = { nazev: "Město", typ: "mesto", x: 0, y: 0, jistota: "kanon" };
  it("reveals major places before towns, landmarks and villages", () => {
    const village = { ...p, typ: "sidlo" }, landmark = { ...p, typ: "misto" };
    expect(placeVisibleAtZoom({ ...p, nazev: "Pevnost Orden", hlavni_mesto: true }, 0)).toBe(true);
    expect(placeVisibleAtZoom({ ...p, typ: "more" }, 0)).toBe(true);
    expect(placeVisibleAtZoom(p, 0)).toBe(false);
    expect(placeVisibleAtZoom(p, .75)).toBe(true);
    expect(placeVisibleAtZoom(landmark, .75)).toBe(false);
    expect(placeVisibleAtZoom(landmark, 1.25)).toBe(true);
    expect(placeVisibleAtZoom(village, 1.25)).toBe(false);
    expect(placeVisibleAtZoom(village, 1.75)).toBe(true);
  });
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
  it("can distinguish the anchored island from an adjacent mainland ring", () => {
    expect(ringContains([[10, 20], [20, 20], [20, 30], [10, 30]], [15, 25])).toBe(true);
    expect(ringContains([[1, 20], [9, 20], [9, 30], [1, 30]], [15, 25])).toBe(false);
  });
  it("chooses by Euclidean distance rather than the first occupied square ring", () => {
    expect(nearestPoint(10, 10, 30, 30, (x, y) => (x === 13 && y === 13) || (x === 14 && y === 10))).toEqual([14, 10]);
    expect(nearestPoint(2, 2, 5, 5, () => false)).toBeUndefined();
  });
});


describe("local world editor history", () => {
  const cache = new Map<string, string>();
  beforeEach(() => {
    cache.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => cache.get(key),
      setItem: (key: string, value: string) => cache.set(key, value),
      removeItem: (key: string) => cache.delete(key),
    });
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
    const source = { places: [1, 2], territories: [], symbols: [] };
    const signature = baseSignature(source);
    const draft = applyPosition(emptyDraft(), 1, [5, 7], [6, 7]);
    cache.set("atlas", JSON.stringify({ signature, draft }));
    expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 0 });
    expect(restoreDraft("atlas", { ...source, places: [2, 1] })).toEqual({ draft: emptyDraft(), stale: 1 });
  });
  it("restores each matching change even if another place or layer changed", () => {
    const source = { places: [{ x: 1 }, { x: 2 }], territories: [{ nazev: "A" }], symbols: [] };
    const draft = { ...emptyDraft(), positions: { 0: [5, 5], 1: [6, 6] }, notes: { 0: "poznámka" } } as const;
    const editable = { ...draft, positions: { 0: [5, 5], 1: [6, 6] } } as Parameters<typeof serializeDraft>[1];
    cache.set("atlas", serializeDraft(source, editable));
    expect(restoreDraft("atlas", { ...source, places: [{ x: 3 }, { x: 4 }, { x: 1 }], territories: [] }))
      .toEqual({ draft: { ...emptyDraft(), positions: { 2: [5, 5] } }, stale: 2 });
  });
  it("discards retired territory offsets and baked borders but preserves compatible edits", () => {
    const hranice: Border[] = [{ body: [[10,10],[20,20]] }];
    const source = { places: [{ x: 2 }], territories: [{ nazev: "A" }], symbols: [], geometry: { hranice } };
    const draft = { ...emptyDraft(), positions: { 0: [5,7] as [number, number] }, notes: { 0: "poznámka" },
      borderSpans: { active: [[{ border: 0, start: 0, end: 1, from: 0, to: 1 }]], frozen: [] },
      geometry: { hranice: [{ ...hranice[0], body: [[10,12],[20,22]] as Border["body"] }] } };
    const legacy = JSON.parse(serializeDraft(source, draft));
    legacy.draft.offsets = { 0: [0,2] };
    legacy.draft.borderOffsets = { 0: [0,2] };
    cache.set("atlas", JSON.stringify(legacy));
    expect(restoreDraft("atlas", source)).toEqual({ draft: { ...draft, geometry: undefined, borderSpans: undefined }, stale: 2 });
    delete legacy.draft.borderOffsets;
    cache.set("atlas", JSON.stringify(legacy));
    expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 1 });
  });
  it("does not restore older border edits whose contour correspondence is unknown", () => {
    const hranice: Border[] = [{ body: [[0,0],[5,0]] }];
    const source = { places: [], symbols: [], territories: [{ nazev: "A" }], geometry: { hranice } };
    const oldDraft = { ...emptyDraft(), notes: { 0: "poznámka" }, geometry: { hranice: [{ body: [[1,0],[5,0]] as Border["body"] }] } };
    cache.set("atlas", serializeDraft(source, oldDraft));
    expect(restoreDraft("atlas", source)).toEqual({ draft: { ...emptyDraft(), notes: oldDraft.notes }, stale: 1 });
  });
  it("restores width, type, and dash from a style-only older border draft", () => {
    const hranice: Border[] = [{ body: [[0,0],[5,0]] }];
    const source = { places: [], symbols: [], territories: [], geometry: { hranice } };
    const draft = { ...emptyDraft(), geometry: { hranice: [{ ...hranice[0], sirka: 6, typ: "statni", carkovana: true }] } };
    cache.set("atlas", serializeDraft(source, draft));
    expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 0 });
  });
  it("keeps safe styles from a partly stale draft without rewriting storage until the next edit", () => {
    const hranice: Border[] = [{ body: [[0,0],[5,0]] }, { body: [[10,0],[15,0]] }];
    const source = { places: [], symbols: [], territories: [{ nazev: "A" }], geometry: { hranice } };
    const oldDraft = { ...emptyDraft(), geometry: { hranice: [{ ...hranice[0], sirka: 6 }, { body: [[11,0],[15,0]] as Border["body"] }] } };
    const stored = serializeDraft(source, oldDraft);
    cache.set("atlas", stored);
    const { draft, stale } = restoreDraft("atlas", source);
    expect(stale).toBe(1);
    expect(draft.geometry?.hranice).toEqual([{ ...hranice[0], sirka: 6 }, hranice[1]]);
    persistDraft("atlas", source, draft, draft);
    expect(cache.get("atlas")).toBe(stored);
    const edited = { ...draft, notes: { 0: "nová poznámka" } };
    persistDraft("atlas", source, edited, draft);
    expect(cache.get("atlas")).toBe(serializeDraft(source, edited));
  });
  it("restores border changes with their contour edits only against the matching territory base", () => {
    const hranice: Border[] = [{ body: [[0,0],[5,0],[10,0]] }];
    const source = { places: [], symbols: [], borders: hranice, geometry: { hranice },
      territories: [{ nazev: "A", body: [[[0,0],[10,0],[0,10]]] as Border["body"][] }] };
    const draft = applyLineEdit(emptyDraft(), source, "hranice", removeVertices(hranice, [{ line: 0, vertex: 2 }]));
    const step = addStep(newHistory(), draft);
    expect(undo(step).current.territoryContours).toBeUndefined();
    expect(redo(undo(step)).current.territoryContours?.[0].body?.[0][1]).toEqual([5,0]);
    cache.set("atlas", serializeDraft(source, draft));
    expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 0 });
    expect(restoreDraft("atlas", { ...source, territories: [] })).toEqual({ draft: emptyDraft(), stale: 1 });
  });
  it("keeps manual border edits and invalidates only rebuilt contours after a city is added", () => {
    const hranice: Border[] = [{ body: [[0, 0], [10, 0]] }];
    const source = { places: [], symbols: [], geometry: { hranice }, territories: [{ nazev: "A" }] };
    const edited: Border[] = [{ body: [[0, 0], [10, 1]] }];
    const before = applyTerritoryRecovery(emptyDraft(), edited, [{ nazev: "A", body: [[[0, 0], [10, 1], [0, 10]]] }]);
    cache.set("atlas", serializeDraft(source, before));
    const latest = { ...source, places: [{ nazev: "Nové město", typ: "mesto" }] };
    const { draft } = restoreDraft("atlas", latest);
    expect(draft.geometry?.hranice).toEqual(edited);
    expect(draft.territoryContours).toBeUndefined();
    expect(draft.rebuiltFrom).toBeUndefined();
    expect(draft.needsTerritoryRecovery).toBe(true);
    const next = { ...draft, notes: { 0: "Poznámka" } };
    persistDraft("atlas", latest, next, draft);
    expect(restoreDraft("atlas", latest).draft).toEqual(next);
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
