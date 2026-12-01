export type CharacterDraft<T> = { data: T; step: number; roll: number[][] | null };
type StoredDraft = CharacterDraft<Record<string, unknown>> & { updatedAt: number };
export type DraftOption = { id: string; name: string; updatedAt: number };
export const draftLifetime = 30 * 24 * 60 * 60 * 1000;
export const draftLeaseLifetime = 90_000;
const heartbeat = 15_000;

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function storageLeases(local: Storage, now: () => number, owner: string) {
  const key = (name: string) => `mont-character-lease:${name}`;
  const read = (name: string): { owner: string; expiresAt: number } | null => {
    try { return JSON.parse(local.getItem(key(name)) || "null"); }
    catch { return null; }
  };
  const held = (name: string) => (read(name)?.expiresAt ?? 0) > now();
  function acquire(name: string, lifetime = draftLeaseLifetime) {
    if (held(name)) return null;
    const renew = () => local.setItem(key(name), JSON.stringify({ owner, expiresAt: now() + lifetime }));
    const owns = () => read(name)?.owner === owner;
    renew();
    if (!owns()) return null;
    return { owns, renew, release: () => { if (owns()) local.removeItem(key(name)); } };
  }
  return { held, acquire };
}

function parseDraft(raw: string | null) {
  try {
    const value = JSON.parse(raw || "null");
    if (value?.data && typeof value.data === "object" && !Array.isArray(value.data)) return value;
  } catch { /* */ }
  return null;
}

function equalJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length
      && a.every((value, i) => equalJson(value, b[i]));
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const entries = Object.entries(a);
  return entries.length === Object.keys(b).length && entries.every(([key, value]) =>
    Object.prototype.hasOwnProperty.call(b, key) && equalJson(value, (b as Record<string, unknown>)[key]));
}

export function restoreDraftData<T extends object>(draft: CharacterDraft<Record<string, unknown>> | null, initial: T, steps: number) {
  if (!draft) return null;
  const step = Number.isInteger(draft.step) && draft.step >= 0 && draft.step < steps ? draft.step : 0;
  const data = { ...initial, ...draft.data };
  if ("pozadi" in initial && !Object.prototype.hasOwnProperty.call(draft.data, "pozadi")) Object.assign(data, { pozadi: "" });
  return { data, step, roll: Array.isArray(draft.roll) ? draft.roll : null };
}

export function characterDraftStore(
  local: Storage, session: Storage, locks: Pick<LockManager, "request" | "query"> | undefined,
  userId: number | undefined, seed: URLSearchParams, now = Date.now, uuid = randomId,
) {
  const account = userId ?? "anonymous";
  const legacyPrefix = `mont-character-draft:${account}:[`;
  const seedKey = JSON.stringify(["druh", "trida", "podtrida", "pozadi"].map(key => seed.get(key) || ""));
  const mappingPrefix = `mont-character-tab:${account}:`;
  const mappingKey = mappingPrefix + seedKey;
  const prefix = `mont-character-draft-v2:${account}:`;
  const leases = locks ? undefined : storageLeases(local, now, uuid());
  type Lease = NonNullable<ReturnType<ReturnType<typeof storageLeases>["acquire"]>>;
  type Claim = { id: string; lease?: Lease };
  const claims = new Map<string, Claim>();
  const keys = (storage = local) => Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
  const read = (id: string): StoredDraft | null => {
    const value = parseDraft(local.getItem(prefix + id));
    return value?.version === 2 && Number.isFinite(value.updatedAt) ? value : null;
  };
  const write = <T>(id: string, { data, step, roll }: CharacterDraft<T>) =>
    local.setItem(prefix + id, JSON.stringify({ data, step, roll, version: 2, updatedAt: now() }));
  const expired = (draft: StoredDraft) => now() - draft.updatedAt >= draftLifetime;

  async function prepare() {
    const migrate = () => {
      for (const key of keys(session).filter(key => key.startsWith(legacyPrefix))) {
        const oldTab = parseDraft(session.getItem(key));
        if (oldTab?.version === 1) {
          const rawShared = local.getItem(key), shared = parseDraft(rawShared);
          const id = uuid();
          write(id, oldTab);
          session.setItem(mappingPrefix + key.slice(legacyPrefix.length - 1), id);
          if (shared?.version === 1 && shared.step === oldTab.step && equalJson(shared.roll, oldTab.roll)
            && equalJson(shared.data, oldTab.data) && local.getItem(key) === rawShared) local.removeItem(key);
        }
        session.removeItem(key);
      }
      for (const key of keys().filter(key => key.startsWith(legacyPrefix))) {
        const raw = local.getItem(key), old = parseDraft(raw);
        if (old?.version === 1) {
          write(uuid(), old);
          if (local.getItem(key) === raw) local.removeItem(key);
        }
      }
    };
    if (locks) await locks.request(prefix, migrate);
    else if (leases) {
      let migration = leases.acquire(prefix, 1000);
      while (!migration) {
        await new Promise(resolve => setTimeout(resolve, 25));
        migration = leases.acquire(prefix, 1000);
      }
      try { migrate(); } finally { migration.release(); }
    }
    await Promise.all(keys().filter(key => key.startsWith(prefix)).map(async key => {
      const id = key.slice(prefix.length);
      const draft = read(id);
      if (!draft || !expired(draft)) return;
      const prune = (owned: boolean) => {
        const latest = read(id);
        if (owned && latest && expired(latest)) local.removeItem(key);
      };
      if (locks) await locks.request(key, { ifAvailable: true }, lock => prune(!!lock));
      else {
        const lease = leases?.acquire(key);
        try { prune(!!lease?.owns()); } finally { lease?.release(); }
      }
    }));
  }

  async function options(): Promise<DraftOption[]> {
    const held = new Set(locks && (await locks.query()).held?.map(lock => lock.name));
    return keys().filter(key => key.startsWith(prefix) && !held.has(key) && !leases?.held(key)).flatMap(key => {
      const id = key.slice(prefix.length), draft = read(id);
      if (!draft || expired(draft)) return [];
      const name = typeof draft.data.jmeno === "string" ? draft.data.jmeno.trim() : "";
      return [{ id, name, updatedAt: draft.updatedAt }];
    }).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function attach(id: string, existing: boolean, unlock: () => void, lease?: Lease) {
    const draft = existing ? read(id) : null;
    if (existing && (!draft || expired(draft))) return null;
    session.setItem(mappingKey, id);
    const current: Claim = { id, lease };
    claims.set(id, current);
    const timer = lease && setInterval(() => {
      const owned = current.lease;
      if (owned?.owns()) owned.renew();
    }, heartbeat);
    return { id, draft, release: () => {
      if (claims.get(id) !== current) return;
      claims.delete(id);
      clearInterval(timer);
      if (current.lease !== lease) current.lease?.release();
      unlock();
    } };
  }

  async function claim(id: string, existing = true) {
    if (!locks) {
      const lease = leases?.acquire(prefix + id);
      if (!lease) return null;
      let result;
      try { result = attach(id, existing, lease.release, lease); return result; }
      finally { if (!result) lease.release(); }
    }
    return new Promise<ReturnType<typeof attach>>((resolve, reject) => {
      void locks.request(prefix + id, { ifAvailable: true }, lock =>
        new Promise<void>(unlock => {
          const result = lock ? attach(id, existing, unlock) : null;
          resolve(result);
          if (!result) unlock();
        })).catch(reject);
    });
  }

  return {
    prepare, options, claim,
    save<T>(id: string, draft: CharacterDraft<T>) {
      const current = claims.get(id);
      if (!current) return;
      if (current.lease && !current.lease.owns()) {
        current.id = uuid();
        current.lease = leases?.acquire(prefix + current.id) ?? undefined;
      }
      current.lease?.renew();
      write(current.id, draft);
      if (session.getItem(mappingKey) !== current.id) session.setItem(mappingKey, current.id);
    },
    mapped: () => session.getItem(mappingKey),
    start: () => claim(uuid(), false),
    clear(id: string) {
      const current = claims.get(id);
      if (!current || (current.lease && !current.lease.owns())) return;
      local.removeItem(prefix + current.id);
      if (session.getItem(mappingKey) === current.id) session.removeItem(mappingKey);
    },
  };
}
