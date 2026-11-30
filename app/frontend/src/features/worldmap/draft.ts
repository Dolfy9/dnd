import type { Border, Point, Territory } from "./audit";
import { affectedBorders } from "./territories";

export type Draft = { positions: Record<number, Point>; symbols: Record<number, Point>; offsets: Record<number, Point>; notes: Record<number, string> };
export type History = { past: Draft[]; current: Draft; future: Draft[] };
export const emptyDraft = (): Draft => ({ positions: {}, symbols: {}, offsets: {}, notes: {} });
export const newHistory = (current = emptyDraft()): History => ({ current, past: [], future: [] });
export const dirty = (draft: Draft) => Object.values(draft).some(items => Object.keys(items).length);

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

type DraftSource = { places: unknown[]; territories: Territory[]; symbols: unknown[]; borders?: Border[] };
const recordsFor = { positions: "places", symbols: "symbols", offsets: "territories", notes: "territories" } as const;

function recordBase(source: DraftSource, layer: keyof Draft, index: number) {
  const record = source[recordsFor[layer]][index];
  if (layer !== "offsets" || !record) return JSON.stringify(record);
  const borders = affectedBorders(source.borders ?? [], source.territories[index].nazev);
  return JSON.stringify([record, borders.map(border => JSON.stringify(border)).sort()]);
}

export function serializeDraft(source: DraftSource, draft: Draft) {
  const bases = Object.fromEntries((Object.keys(recordsFor) as (keyof Draft)[]).map(layer => [
    layer, Object.fromEntries(Object.keys(draft[layer]).map(index => [index, recordBase(source, layer, Number(index))])),
  ]));
  return JSON.stringify({ bases, draft });
}

export function restoreDraft(key: string, source: DraftSource): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved?.bases && saved.draft) {
      return {
        positions: restoreLayer("positions"), symbols: restoreLayer("symbols"),
        offsets: restoreLayer("offsets"), notes: restoreLayer("notes"),
      };
    }
    const { places, territories, symbols } = source;
    if (saved?.signature === baseSignature({ places, territories, symbols }) && saved.draft?.positions && saved.draft?.notes) {
      return { ...emptyDraft(), ...saved.draft, offsets: {} };
    }
    function restoreLayer<K extends keyof Draft>(layer: K): Draft[K] {
      const result: Draft[K] = {};
      const candidates = source[recordsFor[layer]].map((_, i) => recordBase(source, layer, i));
      for (const [index, base] of Object.entries(saved.bases[layer] ?? {})) {
        const match = candidates.indexOf(base as string);
        if (match !== -1 && match === candidates.lastIndexOf(base as string) && index in (saved.draft[layer] ?? {})) {
          result[match] = saved.draft[layer][index];
        }
      }
      return result;
    }
  } catch { /* */ }
  return emptyDraft();
}
