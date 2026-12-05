import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrateMap } from "../../boj/model/mapV2";
import { applyMapBackup } from "./editorUx";
import { useEditorDoc } from "./useEditorDoc";

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), toast: vi.fn() }));
vi.mock("../../../api", () => mocks);
vi.mock("../../../components/ui", () => ({ toast: mocks.toast }));
vi.mock("../assets/manifest", () => ({ fetchAssetManifest: async () => ({}) }));

let root: ReactTestRenderer;
let doc: ReturnType<typeof useEditorDoc>;
const storage = new Map<string, string>();
function Harness() { doc = useEditorDoc("test"); return null; }
const flush = (fn: () => unknown) => act(async () => { await fn(); });

beforeEach(() => {
  vi.resetAllMocks();
  storage.clear();
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(async () => { await flush(() => root?.unmount()); vi.unstubAllGlobals(); });

const mapResponse = { bojove_mapy: [{ id: "test", data: { id: "test", nazev: "Mapa", mrizka: [".."] } }] };

describe("stav bojové mapy", () => {
  it("ukládá posun mřížky s konceptem a vrací ho při kroku zpět", async () => {
    mocks.get.mockResolvedValue(mapResponse);
    mocks.put.mockResolvedValue({});
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => { m.posunMrizky = [1, -2]; }));
    expect(JSON.parse(storage.get("me-draft:test")!).map.posunMrizky).toEqual([1, -2]);
    await flush(doc.save);
    expect(mocks.put).toHaveBeenLastCalledWith("/api/map/bojove/test", expect.objectContaining({ posunMrizky: [1, -2] }));
    await flush(doc.undo);
    await flush(doc.save);
    expect(mocks.put).toHaveBeenLastCalledWith("/api/map/bojove/test", expect.objectContaining({ posunMrizky: [0, 0] }));
  });

  it("removes and saves the missing background from a same-map backup and restores it on undo", async () => {
    const original = { ...mapResponse.bojove_mapy[0].data, obrazek: "bojove/new.png" };
    mocks.get.mockResolvedValue({ bojove_mapy: [{ id: "test", data: original }] });
    mocks.put.mockResolvedValue({});
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => applyMapBackup(m, migrateMap(mapResponse.bojove_mapy[0].data))));
    expect(doc.map).not.toHaveProperty("obrazek");
    await flush(doc.undo);
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).not.toHaveProperty("obrazek");
    await flush(doc.redo);
    await flush(doc.save);
    expect(mocks.put).toHaveBeenLastCalledWith("/api/map/bojove/test", expect.objectContaining({ obrazek: null }));
    await flush(doc.undo);
    expect(doc.map?.obrazek).toBe(original.obrazek);
    await flush(doc.save);
    expect(mocks.put).toHaveBeenLastCalledWith("/api/map/bojove/test", expect.objectContaining({ obrazek: original.obrazek }));
    await flush(() => doc.push(m => applyMapBackup(m, migrateMap({ ...original, obrazek: "bojove/old.png" }))));
    expect(doc.map?.obrazek).toBe("bojove/old.png");
  });

  it.each([undefined, "bojove/old.png"])("does not overwrite a second tab's upload from a stale terrain edit (%s)", async previous => {
    const original = { ...mapResponse.bojove_mapy[0].data, ...(previous ? { obrazek: previous } : {}) };
    let server = { ...original };
    mocks.get.mockImplementation(async () => ({ bojove_mapy: [{ id: "test", data: { ...server } }] }));
    mocks.put.mockImplementation(async (_url, patch) => { server = { ...server, ...patch }; });
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => { m.mrizka = ["#.."]; }));
    server.obrazek = "bojove/another-tab.png";
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).not.toHaveProperty("obrazek");
    expect(server).toMatchObject({ mrizka: ["#.."], obrazek: "bojove/another-tab.png" });
  });

  it("preserves the current server background when restoring a stale terrain draft", async () => {
    mocks.get.mockResolvedValue(mapResponse);
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => { m.mrizka = ["#.."]; }));
    await flush(() => root.unmount());
    const background = "bojove/another-tab.png";
    mocks.get.mockResolvedValue({ bojove_mapy: [{ id: "test", data: { ...mapResponse.bojove_mapy[0].data, obrazek: background } }] });
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.restoreDraft(true));
    expect(doc.map).toMatchObject({ mrizka: ["#.."], obrazek: background });
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).not.toHaveProperty("obrazek");
  });

  it("preserves an explicit backup background removal through draft restore", async () => {
    const backup = mapResponse.bojove_mapy[0].data;
    mocks.get.mockResolvedValue({ bojove_mapy: [{ id: "test", data: { ...backup, obrazek: "bojove/current.png" } }] });
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => applyMapBackup(m, migrateMap(backup))));
    await flush(() => root.unmount());
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.restoreDraft(true));
    expect(doc.map).not.toHaveProperty("obrazek");
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).toHaveProperty("obrazek", null);
  });

  it.each(["bojove/backup.png", null, undefined])("keeps a different legacy draft background (%s)", async obrazek => {
    const stored = mapResponse.bojove_mapy[0].data;
    const legacy = { ts: 123, map: { ...stored, obrazek } };
    storage.set("me-draft:test", JSON.stringify(legacy));
    mocks.get.mockResolvedValue({ bojove_mapy: [{ id: "test", data: { ...stored, obrazek: "bojove/current.png" } }] });
    await flush(() => { root = create(<Harness />); });
    expect(JSON.parse(storage.get("me-draft:test")!)).toEqual({ ...JSON.parse(JSON.stringify(legacy)), backgroundDirty: true });
    await flush(() => doc.restoreDraft(true));
    expect(doc.map?.obrazek).toBe(obrazek);
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).toHaveProperty("obrazek", obrazek ?? null);
  });

  it("can undo an upload that the server already persisted", async () => {
    mocks.get.mockResolvedValue(mapResponse);
    const background = "bojove/upload.png";
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.acceptUploadedBackground(background));
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).not.toHaveProperty("obrazek");
    await flush(doc.undo);
    await flush(doc.save);
    expect(mocks.put.mock.lastCall?.[1]).toHaveProperty("obrazek", null);
  });

  it("nerozlišitelné načítání nahradí stavem chyby nebo nenalezené mapy a umí načíst znovu", async () => {
    mocks.get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({}).mockResolvedValueOnce(mapResponse);
    await flush(() => { root = create(<Harness />); });
    expect(doc.loadState).toBe("error");
    await flush(doc.retryLoad);
    expect(doc.loadState).toBe("missing");
    await flush(doc.retryLoad);
    expect(doc.loadState).toBe("ready");
  });

  it("po chybě zachová historii a vrátí neúspěch volajícímu, po opravě odstraní koncept", async () => {
    mocks.get.mockResolvedValue(mapResponse);
    mocks.put.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
    await flush(() => { root = create(<Harness />); });
    await flush(() => doc.push(m => { m.nazev = "Rozpracovaná"; }));
    await flush(async () => { expect(await doc.save()).toBe(false); });
    expect(doc.saveError).toBe(true);
    expect(doc.dirty).toBe(true);
    expect(doc.canUndo()).toBe(true);
    expect(doc.map?.nazev).toBe("Rozpracovaná");
    expect(storage.has("me-draft:test")).toBe(true);
    await flush(async () => { expect(await doc.save()).toBe(true); });
    expect(doc.saveError).toBe(false);
    expect(doc.dirty).toBe(false);
    expect(storage.has("me-draft:test")).toBe(false);
  });
});
