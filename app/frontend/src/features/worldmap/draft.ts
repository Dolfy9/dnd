import type { Border, Point, Territory, WorldGeometry } from "./audit";
import type { WorldPlace } from "./places";
import { editBorderTracks, type BorderTracks, type LineEdit } from "./borderTracks";
import { updateTerritoryBorders } from "./territoryBorders";
import { lineId } from "./topology";

export type GeometryChanges = Pick<WorldGeometry, "symboly" | "vrstvy" | "oblasti" | "pevnina" | "hranice" | "cesty" | "reky">;
export type LineLayer = "hranice" | "cesty" | "reky";
export type Draft = { positions: Record<number, Point>; symbols: Record<number, Point>; notes: Record<number, string>; geometry?: GeometryChanges; placeList?: WorldPlace[]; borderTracks?: BorderTracks; territoryContours?: Territory[] };
export type History = { past: Draft[]; current: Draft; future: Draft[] };
export const emptyDraft = (): Draft => ({ positions: {}, symbols: {}, notes: {} });
export const newHistory = (current = emptyDraft()): History => ({ current, past: [], future: [] });
export const dirty = (draft: Draft) => Object.values(draft).some(items => items && Object.keys(items).length);

export function addStep(history: History, next: Draft): History {
  if (JSON.stringify(history.current) === JSON.stringify(next)) return history;
  return { current: next, past: [...history.past.slice(-99), history.current], future: [] };
}
export function undo(history: History): History {
  if (!history.past.length) return history;
  return { current: history.past[history.past.length - 1], past: history.past.slice(0, -1), future: [history.current, ...history.future] };
}
export function redo(history: History): History {
  if (!history.future.length) return history;
  return { current: history.future[0], past: [...history.past, history.current], future: history.future.slice(1) };
}
export function applyPosition(draft: Draft, index: number, original: Point, point: Point, key: "positions" | "symbols" = "positions"): Draft {
  const positions = { ...draft[key] };
  if (original[0] === point[0] && original[1] === point[1]) delete positions[index];
  else positions[index] = point;
  return { ...draft, [key]: positions };
}

export function applyLineEdit(draft: Draft, source: { borders: Border[]; territories: Territory[] },
  layer: LineLayer, records: Border[], kind?: LineEdit): Draft {
  const next = { ...draft, geometry: { ...draft.geometry, [layer]: records } };
  if (layer === "hranice") {
    const previous = draft.geometry?.hranice ?? source.borders;
    if (previous === records) return draft;
    next.borderTracks = editBorderTracks(source.borders, previous, records, draft.borderTracks ?? {}, kind);
    const base: Border[] = [], edited: Border[] = [];
    source.borders.forEach((line, i) => {
      for (const part of next.borderTracks![lineId(line, i)] ?? []) {
        base.push({ body: part.base, pozn: line.pozn });
        edited.push({ body: part.body, pozn: line.pozn });
      }
    });
    const contours = updateTerritoryBorders(source.territories, base, edited);
    if (contours !== source.territories) next.territoryContours = contours;
    else delete next.territoryContours;
  }
  return next;
}

export function baseSignature(value: unknown) {
  const s = JSON.stringify(value);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h.toString(36)}`;
}

type DraftSource = { places: unknown[]; territories: Territory[]; symbols: unknown[]; geometry?: GeometryChanges };
const recordsFor = { positions: "places", symbols: "symbols", notes: "territories" } as const;
type RecordLayer = keyof typeof recordsFor;

function recordBase(source: DraftSource, layer: RecordLayer, index: number) {
  return JSON.stringify(source[recordsFor[layer]][index]);
}

export function serializeDraft(source: DraftSource, draft: Draft) {
  const bases = Object.fromEntries((Object.keys(recordsFor) as RecordLayer[]).map(layer => [
    layer, Object.fromEntries(Object.keys(draft[layer]).map(index => [index, recordBase(source, layer, Number(index))])),
  ]));
  const geometryBases = Object.fromEntries(Object.keys(draft.geometry ?? {}).map(key =>
    [key, baseSignature(source.geometry?.[key as keyof GeometryChanges] ?? [])]));
  return JSON.stringify({ bases, draft, geometryBases, placeBase: draft.placeList ? baseSignature(source.places) : undefined,
    territoryBase: draft.territoryContours ? baseSignature(source.territories) : undefined });
}

export function restoreDraft(key: string, source: DraftSource): { draft: Draft; stale: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    let draft = emptyDraft();
    if (saved?.bases && saved.draft) {
      draft = {
        positions: restoreLayer("positions"), symbols: restoreLayer("symbols"),
        notes: restoreLayer("notes"),
      };
    } else {
      const { places, territories, symbols } = source;
      if (saved?.signature === baseSignature({ places, territories, symbols }) && saved.draft?.positions && saved.draft?.notes) {
        draft = { positions: saved.draft.positions, symbols: saved.draft.symbols ?? {}, notes: saved.draft.notes };
      }
    }
    const layers = Object.keys(recordsFor) as RecordLayer[];
    let stale = layers.reduce((count, layer) => count
      + Object.keys(saved?.draft?.[layer] ?? {}).length - Object.keys(draft[layer]).length, 0);
    const retiredOffsets = Object.keys(saved?.draft?.offsets ?? {}).length;
    const translatedBorders = Object.keys(saved?.draft?.borderOffsets ?? {}).length > 0;
    const contours = saved?.draft?.territoryContours;
    for (const [key, value] of Object.entries(saved?.draft?.geometry ?? {})) {
      const layer = key as keyof GeometryChanges;
      if (layer === "hranice" && (translatedBorders ||
          (Array.isArray(contours) && saved.territoryBase !== baseSignature(source.territories)))) {
        stale++;
      } else if (Array.isArray(value) && saved.geometryBases?.[layer] === baseSignature(source.geometry?.[layer] ?? [])) {
        draft.geometry = { ...draft.geometry, [layer]: value };
        if (layer === "hranice" && Array.isArray(contours)) draft.territoryContours = contours;
        if (layer === "hranice" && saved.draft.borderTracks) draft.borderTracks = saved.draft.borderTracks;
      } else stale++;
    }
    if (Array.isArray(saved?.draft?.placeList)) {
      if (saved.placeBase === baseSignature(source.places)) {
        draft.placeList = saved.draft.placeList;
        stale -= Object.keys(saved.draft.positions ?? {}).length - Object.keys(draft.positions).length;
        draft.positions = saved.draft.positions ?? {};
      }
      else stale++;
    }
    return { draft, stale: stale + retiredOffsets };
    function restoreLayer<K extends RecordLayer>(layer: K): Draft[K] {
      const result: Draft[K] = {};
      const candidates = source[recordsFor[layer]].map((_, i) => recordBase(source, layer, i));
      for (const [index, base] of Object.entries(saved.bases[layer] ?? {})) {
        const match = candidates.findIndex(candidate => candidate === base);
        if (match !== -1 && candidates.lastIndexOf(candidates[match]) === match && index in (saved.draft[layer] ?? {})) {
          result[match] = saved.draft[layer][index];
        }
      }
      return result;
    }
  } catch { /* */ }
  return { draft: emptyDraft(), stale: 0 };
}
