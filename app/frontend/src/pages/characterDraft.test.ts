import { describe, expect, it, vi } from "vitest";
import { characterDraftStore, draftLeaseLifetime, draftLifetime, restoreDraftData } from "./characterDraft";

function storage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: index => [...entries.keys()][index] ?? null,
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: key => { entries.delete(key); },
    clear: () => entries.clear(),
  };
}

function setup(withLocks = true) {
  const local = storage(), held = new Set<string>();
  const locks = {
    async query() {
      await Promise.resolve();
      return { held: [...held].map(name => ({ name })) };
    },
    async request(name: string, options: unknown, callback?: (lock: object | null) => unknown) {
      const run = callback ?? options as (lock: object | null) => unknown;
      if (held.has(name)) return run(null);
      held.add(name);
      try { return await run({ name }); }
      finally { held.delete(name); }
    },
  } as Pick<LockManager, "request" | "query">;
  let serial = 0, time = 100;
  const tab = (session = storage(), user = 8, search = "trida=Wizard") =>
    characterDraftStore(local, session, withLocks ? locks : undefined, user, new URLSearchParams(search), () => time, () => String(++serial));
  return { local, tab, setTime: (value: number) => { time = value; } };
}

const draft = (jmeno: string) => ({ data: { jmeno, pozadi: "" }, step: 4, roll: [[6, 5, 4, 1]] });

describe("koncept postavy", () => {
  it("renews an HTTP lease, allows expired leases to be claimed and saves stale editors as a new draft", async () => {
    vi.useFakeTimers();
    try {
      const { tab, setTime } = setup(false);
      const first = tab(), other = tab();
      await first.prepare();
      const a = (await first.start())!;
      first.save(a.id, draft("Ira"));
      setTime(100 + draftLeaseLifetime / 2);
      await vi.advanceTimersByTimeAsync(15_000);
      setTime(101 + draftLeaseLifetime);
      expect(await other.options()).toEqual([]);
      expect(await other.claim(a.id)).toBeNull();
      setTime(101 + 2 * draftLeaseLifetime);
      expect((await other.options()).map(option => option.id)).toEqual([a.id]);
      const b = (await other.claim(a.id))!;
      expect(b.draft?.data.jmeno).toBe("Ira");
      first.clear(a.id);
      other.save(b.id, draft("Obnovený"));
      first.save(a.id, draft("Pokračování ve staré kartě"));
      const fork = first.mapped()!;
      expect(fork).not.toBe(a.id);
      a.release();
      expect(await first.claim(b.id)).toBeNull();
      b.release();
      expect(await tab().options()).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: a.id, name: "Obnovený" }),
        expect.objectContaining({ id: fork, name: "Pokračování ve staré kartě" }),
      ]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains data, step, rolls and a cleared prefilled background after closing the tab", async () => {
    const { tab } = setup();
    const first = tab(), handle = (await first.start())!;
    first.save(handle.id, draft("Ira"));
    handle.release();
    const reopened = tab();
    expect(reopened.mapped()).toBeNull();
    expect(await reopened.options()).toEqual([{ id: handle.id, name: "Ira", updatedAt: 100 }]);
    const resumed = (await reopened.claim(handle.id))!;
    expect(restoreDraftData(resumed.draft, { pozadi: "Sage" }, 10)).toEqual(draft("Ira"));
    expect(reopened.mapped()).toBe(handle.id);
    resumed.release();
  });

  it("isolates copied tab mappings, rejects a second claim and only deletes the finished draft", async () => {
    const { tab } = setup();
    const session = storage(), a = tab(session);
    const first = (await a.start())!;
    a.save(first.id, draft("První"));
    const copy = storage();
    copy.setItem(session.key(0)!, first.id);
    const b = tab(copy);
    expect(b.mapped()).toBe(first.id);
    expect(await b.claim(first.id)).toBeNull();
    expect(await b.options()).toEqual([]);
    const second = (await b.start())!;
    b.save(second.id, draft("Druhý"));
    a.clear(first.id);
    first.release();
    second.release();
    expect(await a.options()).toEqual([{ id: second.id, name: "Druhý", updatedAt: 100 }]);
    expect(await a.claim(first.id)).toBeNull();
    expect(await tab(storage(), 9).options()).toEqual([]);
  });

  it("lists drafts newest first across wizard entry points and prunes expired unclaimed drafts", async () => {
    const { local, tab, setTime } = setup();
    const a = tab();
    const [first, second, third] = await Promise.all([a.start(), a.start(), a.start()]);
    a.save(first!.id, draft("Starý"));
    first!.release();
    setTime(100 + draftLifetime);
    a.save(second!.id, draft("Druhý"));
    second!.release();
    setTime(101 + draftLifetime);
    a.save(third!.id, draft("Poslední"));
    third!.release();
    const b = tab(storage(), 8, "druh=Elf");
    await b.prepare();
    expect((await b.options()).map(option => option.name)).toEqual(["Poslední", "Druhý"]);
    expect(local.getItem(`mont-character-draft-v2:8:${first!.id}`)).toBeNull();
  });

  it("migrates the legacy local draft and the previous tab payload without storing a payload in sessionStorage", async () => {
    const { local, tab } = setup();
    const session = storage();
    const localKey = 'mont-character-draft:8:["","","","Sage"]';
    const sessionKey = 'mont-character-draft:8:["","Wizard","",""]';
    local.setItem(localKey, JSON.stringify({ version: 1, data: { jmeno: "Starý" }, step: 10 }));
    session.setItem(sessionKey, JSON.stringify({ ...draft("Z karty"), version: 1 }));
    const store = tab(session);
    await store.prepare();
    expect(local.getItem(localKey)).toBeNull();
    expect(session.getItem(sessionKey)).toBeNull();
    expect(session.length).toBe(1);
    const recovered = (await store.claim(store.mapped()!))!;
    expect(recovered.draft?.data.jmeno).toBe("Z karty");
    const [legacy] = await store.options();
    expect(legacy.name).toBe("Starý");
    const old = (await store.claim(legacy.id))!;
    expect(restoreDraftData(old.draft, { pozadi: "Sage" }, 10)).toEqual({
      data: { jmeno: "Starý", pozadi: "" }, step: 0, roll: null,
    });
    recovered.release();
    old.release();
  });

  it.each([true, false])("keeps the shared draft unclaimed when a tab has only a legacy discard marker (Web Locks: %s)", async withLocks => {
    const { local, tab } = setup(withLocks);
    const session = storage();
    const key = 'mont-character-draft:8:["","Wizard","",""]';
    session.setItem(key, "null");
    local.setItem(key, JSON.stringify({ ...draft("Sdílená postava"), version: 1 }));
    const store = tab(session);
    await store.prepare();
    expect(local.getItem(key)).toBeNull();
    expect(session.getItem(key)).toBeNull();
    expect(store.mapped()).toBeNull();
    const [shared] = await store.options();
    expect(shared.name).toBe("Sdílená postava");
    const recovered = (await store.claim(shared.id))!;
    expect(recovered.draft?.data).toEqual(draft("Sdílená postava").data);
    recovered.release();
  });

  it("migrates different drafts under the same legacy key separately and clears only the selected draft", async () => {
    const { local, tab } = setup();
    const session = storage();
    const key = 'mont-character-draft:8:["","Wizard","",""]';
    const shared = JSON.stringify({ ...draft("Sdílená postava"), version: 1 });
    local.setItem(key, shared);
    session.setItem(key, JSON.stringify({ ...draft("Novější"), version: 1 }));
    const first = tab(session);
    await first.prepare();
    expect(local.getItem(key)).toBeNull();
    const active = (await first.claim(first.mapped()!))!;
    expect(active.draft?.data.jmeno).toBe("Novější");
    const reopened = tab(storage(), 8, "druh=Elf");
    expect(reopened.mapped()).toBeNull();
    const [survivor] = await reopened.options();
    expect(survivor).toEqual({ id: expect.any(String), name: "Sdílená postava", updatedAt: 100 });
    expect(survivor.id).not.toBe(active.id);
    const laterShared = JSON.stringify({ ...draft("Další sdílená postava"), version: 1 });
    local.setItem(key, laterShared);
    first.clear(active.id);
    expect(first.mapped()).toBeNull();
    expect(local.getItem(key)).toBe(laterShared);
    active.release();

    await reopened.prepare();
    expect(local.getItem(key)).toBeNull();
    expect((await reopened.options()).map(option => option.name)).toEqual(["Sdílená postava", "Další sdílená postava"]);
  });

  it("migrates equal legacy copies as one draft even when nested object keys are ordered differently", async () => {
    const { local, tab } = setup();
    const session = storage();
    const key = 'mont-character-draft:8:["","Wizard","",""]';
    const payload = { ...draft("Ira"), version: 1, data: { jmeno: "Ira", pozadi: "", asi_pozadi: { INT: 2, WIS: 1 } } };
    local.setItem(key, JSON.stringify(payload));
    session.setItem(key, JSON.stringify({ ...payload, data: { asi_pozadi: { WIS: 1, INT: 2 }, pozadi: "", jmeno: "Ira" } }));
    const store = tab(session);
    await store.prepare();
    expect(local.getItem(key)).toBeNull();
    expect(session.getItem(key)).toBeNull();
    const active = (await store.claim(store.mapped()!))!;
    expect(active.draft?.data).toEqual(payload.data);
    expect(await tab().options()).toEqual([]);
    store.clear(active.id);
    active.release();
    await store.prepare();
    expect(await store.options()).toEqual([]);
  });
});
