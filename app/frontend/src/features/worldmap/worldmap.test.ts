import { beforeEach, describe, expect, it, vi } from "vitest";
import { correctionTarget, nearestPoint, ringContains } from "./audit";
import type { Border, Correction } from "./audit";
import { associatedBorders, moveBorders, moveTerritory } from "./territories";
import { addStep, applyPosition, baseSignature, draftBorders, emptyDraft, newHistory, redo, restoreDraft, serializeDraft, undo } from "./draft";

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
  it("can distinguish the anchored island from an adjacent mainland ring", () => {
    expect(ringContains([[10, 20], [20, 20], [20, 30], [10, 30]], [15, 25])).toBe(true);
    expect(ringContains([[1, 20], [9, 20], [9, 30], [1, 30]], [15, 25])).toBe(false);
  });
  it("chooses by Euclidean distance rather than the first occupied square ring", () => {
    expect(nearestPoint(10, 10, 30, 30, (x, y) => (x === 13 && y === 13) || (x === 14 && y === 10))).toEqual([14, 10]);
    expect(nearestPoint(2, 2, 5, 5, () => false)).toBeUndefined();
  });
});

describe("territory translations", () => {
  it("shows, restores and saves a vertex edited after translating its territory without adding the offset again", () => {
    const hranice: Border[] = [{ pozn: "hranice Briria / Nölien", body: [[10,20],[30,40]] }];
    const territories = [{ nazev: "Briria" }];
    const source = { places: [], territories, symbols: [], borders: hranice, geometry: { hranice } };
    const offsets = { 0: [0, -5] as [number, number] };
    const moved = { ...emptyDraft(), offsets };
    const drawn = draftBorders(moved, hranice, territories);
    expect(drawn[0].body).toEqual([[10,15],[30,35]]);
    const geometry = { hranice: [{ ...drawn[0], body: [[11,14], drawn[0].body[1]] as Border["body"] }] };
    const draft = { ...moved, geometry, borderOffsets: offsets };
    expect(draftBorders(draft, hranice, territories)).toEqual(geometry.hranice);
    expect(draftBorders(draft, hranice, territories, { 0: [0,-7] })[0].body).toEqual([[11,12],[30,33]]);
    vi.stubGlobal("localStorage", { getItem: () => serializeDraft(source, draft) });
    try {
      expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 0 });
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps all three borders at the Khearaz junction attached", () => {
    const borders: Border[] = [
      { pozn: "hranice Khearaz / Mönohen", junctionEnd: "triple", body: [[1457, 689], [1604, 484]] },
      { pozn: "hranice Khearaz / Banerbo", junctionEnd: "triple", body: [[1499, 459], [1604, 484]] },
      { pozn: "hranice Mönohen / Banerbo", junctionStart: "triple", body: [[1604, 484], [1650, 450], [1716, 413]] },
    ];
    const translated = moveBorders(borders, [{ nazev: "Khearaz" }], { 0: [10, 20] });
    expect(translated.map(b => b.body)).toEqual([
      [[1467, 709], [1614, 504]], [[1509, 479], [1614, 504]], [[1614, 504], [1650, 450], [1716, 413]],
    ]);
    expect(borders[2].body[0]).toEqual([1604, 484]);
  });
  it("clips the passed vertices when Khearaz moves seven pixels north", () => {
    const direct: Border = { pozn: "hranice Khearaz / Mönohen", junctionEnd: "triple", body: [[1457, 689], [1604, 484]] };
    const neighbour: Border = { pozn: "hranice Mönohen / Banerbo", junctionStart: "triple",
      body: [[1604, 484], [1604, 484], [1604, 483], [1604, 482], [1604, 477], [1605, 477], [1606, 476], [1716, 413]] };
    const countries = [{ nazev: "Khearaz" }];
    const offset: Record<number, [number, number]> = { 0: [0, -7] };
    const expected = [[1604, 477], [1605, 477], [1606, 476], [1716, 413]];
    expect(moveBorders([direct, neighbour], countries, offset)[1].body).toEqual(expected);
    expect(moveBorders([direct, { ...neighbour, junctionStart: undefined, junctionEnd: "triple", body: [...neighbour.body].reverse() }], countries, offset)[1].body)
      .toEqual([...expected].reverse());
  });
  it("moves named shared lines once, preserves unrelated lines and refuses conflicting offsets", () => {
    const countries = [{ nazev: "Briria" }, { nazev: "Nöet" }];
    const shared = { pozn: "hranice Briria / Nöet (mapa hranic DM)", body: [[5, 10], [7, 20]] as [number, number][] };
    const unrelated = { ...shared, pozn: "jižní hranice DM: čárkovaný úsek v moři" };
    expect(associatedBorders([shared, unrelated], "Nöet")).toEqual([shared]);
    expect(moveBorders([shared, unrelated], countries, { 0: [2, -3], 1: [2, -3] }))
      .toEqual([{ ...shared, body: [[7, 7], [9, 17]] }, unrelated]);
    expect(moveBorders([shared], countries, { 1: [1, 1] })[0].body[0]).toEqual([6, 11]);
    expect(() => moveBorders([shared], countries, { 0: [2, -3], 1: [2, 3] })).toThrow("Společnou hranici");
    expect(moveTerritory({ nazev: "Briria", body: [shared.body], pas: [shared.body] }, [2, -3]))
      .toEqual({ nazev: "Briria", body: [[[7, 7], [9, 17]]], pas: [[[7, 7], [9, 17]]] });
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
  it("restores territory offsets only when direct and neighbouring junction borders still match", () => {
    const direct: Border = { pozn: "hranice A / B", junctionEnd: "triple", body: [[10, 10], [20, 20]] };
    const neighbour: Border = { pozn: "hranice B / C", junctionStart: "triple", body: [[20, 20], [30, 30]] };
    const unrelated: Border = { pozn: "hranice C / D", body: [[80, 90], [100, 100]] };
    const source = { places: [], territories: [{ nazev: "A", pozn: "původní poznámka", body: [direct.body] }],
      symbols: [], borders: [direct, neighbour, unrelated] };
    const draft = { ...emptyDraft(), offsets: { 0: [2, 5] as [number, number] }, notes: { 0: "poznámka" } };
    cache.set("atlas", serializeDraft(source, draft));
    const noted = { ...neighbour, pozn: "hranice B / C (aktualizovaná poznámka)" };
    expect(restoreDraft("atlas", { ...source, borders: [noted, direct] })).toEqual({ draft, stale: 0 });
    const legacy = JSON.parse(serializeDraft(source, draft));
    legacy.bases.offsets[0] = JSON.stringify([source.territories[0], [direct, neighbour].map(b => JSON.stringify(b)).sort()]);
    cache.set("atlas", JSON.stringify(legacy));
    expect(restoreDraft("atlas", { ...source, borders: [noted, direct] })).toEqual({ draft, stale: 0 });
    expect(restoreDraft("atlas", { ...source, territories: [{ ...source.territories[0], pozn: "nová poznámka" }] }))
      .toEqual({ draft: { ...draft, notes: {} }, stale: 1 });
    expect(restoreDraft("atlas", { ...source, territories: [{ ...source.territories[0], body: [neighbour.body] }] }))
      .toEqual({ draft: emptyDraft(), stale: 2 });
    expect(restoreDraft("atlas", { ...source, borders: [direct, { ...neighbour, body: [[20, 20], [31, 31]] }] }))
      .toEqual({ draft: { ...draft, offsets: {} }, stale: 1 });
    expect(restoreDraft("atlas", { ...source, borders: [neighbour] })).toEqual({ draft: { ...draft, offsets: {} }, stale: 1 });
    cache.set("atlas", JSON.stringify({ bases: { offsets: { 0: JSON.stringify(source.territories[0]) } }, draft }));
    expect(restoreDraft("atlas", source).draft.offsets).toEqual({});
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
