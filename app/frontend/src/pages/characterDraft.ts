export type CharacterDraft<T> = { data: T; step: number; roll: number[][] | null };

export function characterDraftKey(userId: number | undefined, search: URLSearchParams) {
  return `mont-character-draft:${userId ?? "anonymous"}:${JSON.stringify(
    ["druh", "trida", "podtrida", "pozadi"].map(key => search.get(key) || ""),
  )}`;
}

export function readCharacterDraft<T extends object>(
  storage: Pick<Storage, "getItem">, key: string, initial: T, steps: number,
): CharacterDraft<T> | null {
  try {
    const draft = JSON.parse(storage.getItem(key) || "null");
    if (draft?.version !== 1 || !draft.data || typeof draft.data !== "object" || Array.isArray(draft.data)) return null;
    const step = Number.isInteger(draft.step) && draft.step >= 0 && draft.step < steps ? draft.step : 0;
    const data = { ...initial, ...draft.data };
    if ("pozadi" in initial && !Object.prototype.hasOwnProperty.call(draft.data, "pozadi")) Object.assign(data, { pozadi: "" });
    return { data, step, roll: Array.isArray(draft.roll) ? draft.roll : null };
  } catch { return null; }
}

export function writeCharacterDraft<T>(
  storage: Pick<Storage, "setItem">, key: string, draft: CharacterDraft<T>,
) {
  storage.setItem(key, JSON.stringify({ ...draft, version: 1 }));
}

export function restoreCharacterDraft<T extends object>(
  session: Pick<Storage, "getItem">, previous: Pick<Storage, "getItem">,
  key: string, initial: T, steps: number,
) {
  return session.getItem(key) === null
    ? readCharacterDraft(previous, key, initial, steps)
    : readCharacterDraft(session, key, initial, steps);
}

export function clearCharacterDraft(storage: Pick<Storage, "setItem">, key: string) {
  storage.setItem(key, "null");
}
