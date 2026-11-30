import type { Point } from "./audit";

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

export function restoreDraft(key: string, signature: string): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved?.signature === signature && saved.draft?.positions && saved.draft?.notes) return { ...emptyDraft(), ...saved.draft };
  } catch { /* */ }
  return emptyDraft();
}
