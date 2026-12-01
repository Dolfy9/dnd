export type CharacterDraft<T> = { data: T; step: number; roll: number[][] | null };
type StoredDraft = CharacterDraft<Record<string, unknown>> & { updatedAt: number; legacyKey?: string };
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
  const seedLegacyKey = legacyPrefix + seedKey.slice(1);
  const mappingPrefix = `mont-character-tab:${account}:`;
  const mappingKey = mappingPrefix + seedKey;
  const prefix = `mont-character-draft-v2:${account}:`;
  const leases = locks ? undefined : storageLeases(local, now, uuid());
  type Lease = NonNullable<ReturnType<ReturnType<typeof storageLeases>["acquire"]>>;
  type Claim = { id: string; legacyKey: string; lease?: Lease };
  const claims = new Map<string, Claim>();
  const keys = (storage = local) => Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
  const read = (id: string): StoredDraft | null => {
    const value = parseDraft(local.getItem(prefix + id));
    return value?.version === 2 && Number.isFinite(value.updatedAt) ? value : null;
  };
  const write = <T>(id: string, draft: CharacterDraft<T>, legacyKey: string) =>
    local.setItem(prefix + id, JSON.stringify({ ...draft, version: 2, updatedAt: now(), legacyKey }));
  const forgetLegacy = (key: string) => {
    local.removeItem(key);
    session.removeItem(key);
  };
  const expired = (draft: StoredDraft) => now() - draft.updatedAt >= draftLifetime;

  async function prepare() {
    const migrate = () => {
      for (const key of keys(session).filter(key => key.startsWith(legacyPrefix))) {
        const raw = session.getItem(key), oldTab = parseDraft(raw);
        if (raw === "null") {
          forgetLegacy(key);
          continue;
        }
        if (oldTab?.version === 1) {
          const id = uuid();
          write(id, oldTab, key);
          session.setItem(mappingPrefix + key.slice(legacyPrefix.length - 1), id);
          forgetLegacy(key);
        } else {
          session.removeItem(key);
        }
      }
      for (const key of keys().filter(key => key.startsWith(legacyPrefix))) {
        const old = parseDraft(local.getItem(key));
        if (old?.version === 1) {
          write(uuid(), old, key);
          local.removeItem(key);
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
    const legacyKey = typeof draft?.legacyKey === "string" && draft.legacyKey.startsWith(legacyPrefix)
      ? draft.legacyKey : seedLegacyKey;
    const current: Claim = { id, lease, legacyKey };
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
      write(current.id, draft, current.legacyKey);
      if (session.getItem(mappingKey) !== current.id) session.setItem(mappingKey, current.id);
    },
    mapped: () => session.getItem(mappingKey),
    start: () => claim(uuid(), false),
    clear(id: string) {
      const current = claims.get(id);
      if (!current || (current.lease && !current.lease.owns())) return;
      forgetLegacy(current.legacyKey);
      local.removeItem(prefix + current.id);
      if (session.getItem(mappingKey) === current.id) session.removeItem(mappingKey);
    },
  };
}
