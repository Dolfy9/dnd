import type { Border, Point, Territory, WorldGeometry } from "./audit";
import type { WorldPlace } from "./places";
import { affectedBorders, moveBorders } from "./territories";

export type GeometryChanges = Pick<WorldGeometry, "symboly" | "vrstvy" | "oblasti" | "pevnina" | "hranice" | "cesty" | "reky">;
export type Draft = { positions: Record<number, Point>; symbols: Record<number, Point>; offsets: Record<number, Point>; notes: Record<number, string>; geometry?: GeometryChanges; placeList?: WorldPlace[]; borderOffsets?: Record<number, Point> };
export type History = { past: Draft[]; current: Draft; future: Draft[] };
export const emptyDraft = (): Draft => ({ positions: {}, symbols: {}, offsets: {}, notes: {} });
export const newHistory = (current = emptyDraft()): History => ({ current, past: [], future: [] });
export const dirty = (draft: Draft) => Object.values(draft).some(items => items && Object.keys(items).length);

export function draftBorders(draft: Draft, base: Border[], territories: Territory[], offsets = draft.offsets) {
  const previous = draft.borderOffsets ?? {};
  const delta: Record<number, Point> = {};
  for (const key of new Set([...Object.keys(offsets), ...Object.keys(previous)])) {
    const i = Number(key), [x,y] = offsets[i] ?? [0,0], [oldX,oldY] = previous[i] ?? [0,0];
    if (x !== oldX || y !== oldY) delta[i] = [x - oldX, y - oldY];
  }
  const borders = draft.geometry?.hranice ?? base;
  return Object.keys(delta).length ? moveBorders(borders, territories, delta) : borders;
}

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

export function baseSignature(value: unknown) {
  const s = JSON.stringify(value);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h.toString(36)}`;
}

type DraftSource = { places: unknown[]; territories: Territory[]; symbols: unknown[]; borders?: Border[]; geometry?: GeometryChanges };
const recordsFor = { positions: "places", symbols: "symbols", offsets: "territories", notes: "territories" } as const;
type RecordLayer = keyof typeof recordsFor;

function territoryGeometry({ nazev, body, pas }: Territory) {
  return { nazev, body, pas };
}

function recordBase(source: DraftSource, layer: RecordLayer, index: number) {
  const record = source[recordsFor[layer]][index];
  if (layer !== "offsets" || !record) return JSON.stringify(record);
  const territory = territoryGeometry(source.territories[index]);
  const borders = affectedBorders(source.borders ?? [], territory.nazev);
  return JSON.stringify([territory, borders.map(border => JSON.stringify(border.junctionStart || border.junctionEnd
    ? { body: border.body, junctionStart: border.junctionStart, junctionEnd: border.junctionEnd } : border.body)).sort()]);
}

function savedRecordBase(layer: RecordLayer, base: unknown) {
  if (layer !== "offsets" || typeof base !== "string") return base;
  try {
    const [record, borders] = JSON.parse(base);
    return JSON.stringify([territoryGeometry(record), borders.map((border: string) => {
      const geometry = JSON.parse(border);
      return Array.isArray(geometry) ? border : JSON.stringify(geometry.junctionStart || geometry.junctionEnd
        ? { body: geometry.body, junctionStart: geometry.junctionStart, junctionEnd: geometry.junctionEnd } : geometry.body);
    }).sort()]);
  } catch {
    return base;
  }
}

export function serializeDraft(source: DraftSource, draft: Draft) {
  const bases = Object.fromEntries((Object.keys(recordsFor) as RecordLayer[]).map(layer => [
    layer, Object.fromEntries(Object.keys(draft[layer]).map(index => [index, recordBase(source, layer, Number(index))])),
  ]));
  const geometryBases = Object.fromEntries(Object.keys(draft.geometry ?? {}).map(key =>
    [key, baseSignature(source.geometry?.[key as keyof GeometryChanges] ?? [])]));
  return JSON.stringify({ bases, draft, geometryBases, placeBase: draft.placeList ? baseSignature(source.places) : undefined });
}

export function restoreDraft(key: string, source: DraftSource): { draft: Draft; stale: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    let draft = emptyDraft();
    if (saved?.bases && saved.draft) {
      draft = {
        positions: restoreLayer("positions"), symbols: restoreLayer("symbols"),
        offsets: restoreLayer("offsets"), notes: restoreLayer("notes"),
      };
    } else {
      const { places, territories, symbols } = source;
      if (saved?.signature === baseSignature({ places, territories, symbols }) && saved.draft?.positions && saved.draft?.notes) {
        draft = { ...emptyDraft(), ...saved.draft, offsets: {} };
      }
    }
    const layers = Object.keys(recordsFor) as RecordLayer[];
    let stale = layers.reduce((count, layer) => count
      + Object.keys(saved?.draft?.[layer] ?? {}).length - Object.keys(draft[layer]).length, 0);
    for (const [key, value] of Object.entries(saved?.draft?.geometry ?? {})) {
      const layer = key as keyof GeometryChanges;
      const borderOffsets = layer === "hranice" ? saved.draft.borderOffsets : undefined;
      const offsetsMatch = !borderOffsets || baseSignature(saved.draft.offsets) === baseSignature(draft.offsets);
      if (Array.isArray(value) && offsetsMatch && saved.geometryBases?.[layer] === baseSignature(source.geometry?.[layer] ?? [])) {
        draft.geometry = { ...draft.geometry, [layer]: value };
        if (borderOffsets) draft.borderOffsets = borderOffsets;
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
    return { draft, stale };
    function restoreLayer<K extends RecordLayer>(layer: K): Draft[K] {
      const result: Draft[K] = {};
      const candidates = source[recordsFor[layer]].map((_, i) => recordBase(source, layer, i));
      for (const [index, base] of Object.entries(saved.bases[layer] ?? {})) {
        const record = savedRecordBase(layer, base);
        const match = candidates.findIndex(candidate => candidate === record);
        if (match !== -1 && candidates.lastIndexOf(candidates[match]) === match && index in (saved.draft[layer] ?? {})) {
          result[match] = saved.draft[layer][index];
        }
      }
      return result;
    }
  } catch { /* */ }
  return { draft: emptyDraft(), stale: 0 };
}
