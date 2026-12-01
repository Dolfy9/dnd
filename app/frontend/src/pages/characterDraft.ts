export type CharacterDraft<T> = { data: T; step: number; roll: number[][] | null };
type StoredDraft = CharacterDraft<Record<string, unknown>> & { updatedAt: number };
export type DraftOption = { id: string; name: string; updatedAt: number };
export const draftLifetime = 30 * 24 * 60 * 60 * 1000;

function parseDraft(raw: string | null) {
  try {
    const value = JSON.parse(raw || "null");
    if (value?.data && typeof value.data === "object" && !Array.isArray(value.data)) return value;
  } catch { /* */ }
  return null;
}

export function restoreDraftData<T extends object>(draft: CharacterDraft<Record<string, unknown>> | null, initial: T, steps: number) {
  if (!draft) return null;
  const step = Number.isInteger(draft.step) && draft.step >= 0 && draft.step < steps ? draft.step : 0;
  const data = { ...initial, ...draft.data };
  if ("pozadi" in initial && !Object.prototype.hasOwnProperty.call(draft.data, "pozadi")) Object.assign(data, { pozadi: "" });
  return { data, step, roll: Array.isArray(draft.roll) ? draft.roll : null };
}

export function characterDraftStore(
  local: Storage, session: Storage, locks: Pick<LockManager, "request" | "query">,
  userId: number | undefined, seed: URLSearchParams, now = Date.now, uuid: () => string = () => crypto.randomUUID(),
) {
  const account = userId ?? "anonymous";
  const legacyPrefix = `mont-character-draft:${account}:[`;
  const seedKey = JSON.stringify(["druh", "trida", "podtrida", "pozadi"].map(key => seed.get(key) || ""));
  const mappingPrefix = `mont-character-tab:${account}:`;
  const mappingKey = mappingPrefix + seedKey;
  const prefix = `mont-character-draft-v2:${account}:`;
  const keys = (storage = local) => Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
  const read = (id: string): StoredDraft | null => {
    const value = parseDraft(local.getItem(prefix + id));
    return value?.version === 2 && Number.isFinite(value.updatedAt) ? value : null;
  };
  const save = <T>(id: string, draft: CharacterDraft<T>) =>
    local.setItem(prefix + id, JSON.stringify({ ...draft, version: 2, updatedAt: now() }));
  const expired = (draft: StoredDraft) => now() - draft.updatedAt >= draftLifetime;

  async function prepare() {
    await locks.request(prefix, () => {
      for (const key of keys(session).filter(key => key.startsWith(legacyPrefix))) {
        const raw = session.getItem(key), oldTab = parseDraft(raw);
        if (oldTab?.version === 1) {
          const id = uuid();
          save(id, oldTab);
          session.setItem(mappingPrefix + key.slice(legacyPrefix.length - 1), id);
          if (local.getItem(key) === raw) local.removeItem(key);
        }
        session.removeItem(key);
      }
      for (const key of keys().filter(key => key.startsWith(legacyPrefix))) {
        const old = parseDraft(local.getItem(key));
        if (old?.version === 1) {
          save(uuid(), old);
          local.removeItem(key);
        }
      }
    });
    await Promise.all(keys().filter(key => key.startsWith(prefix)).map(async key => {
      const id = key.slice(prefix.length);
      const draft = read(id);
      if (!draft || !expired(draft)) return;
      await locks.request(key, { ifAvailable: true }, lock => {
        const latest = read(id);
        if (lock && latest && expired(latest)) local.removeItem(key);
      });
    }));
  }

  async function options(): Promise<DraftOption[]> {
    const held = new Set((await locks.query()).held?.map(lock => lock.name));
    return keys().filter(key => key.startsWith(prefix) && !held.has(key)).flatMap(key => {
      const id = key.slice(prefix.length), draft = read(id);
      if (!draft || expired(draft)) return [];
      const name = typeof draft.data.jmeno === "string" ? draft.data.jmeno.trim() : "";
      return [{ id, name, updatedAt: draft.updatedAt }];
    }).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function claim(id: string, existing = true) {
    return new Promise<{ id: string; draft: StoredDraft | null; release: () => void } | null>((resolve, reject) => {
      void locks.request(prefix + id, { ifAvailable: true }, lock => {
        const draft = lock && existing ? read(id) : null;
        if (!lock || (existing && (!draft || expired(draft)))) { resolve(null); return; }
        session.setItem(mappingKey, id);
        return new Promise<void>(release => resolve({ id, draft, release }));
      }).catch(reject);
    });
  }

  return {
    prepare, options, claim, save,
    mapped: () => session.getItem(mappingKey),
    start: () => claim(uuid(), false),
    clear(id: string) {
      local.removeItem(prefix + id);
    },
  };
}
