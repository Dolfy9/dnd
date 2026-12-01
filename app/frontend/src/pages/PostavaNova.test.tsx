import { act, create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import PostavaNova from "./PostavaNova";
import { post } from "../api";
import { useObsah } from "../components/ContentPicker";

vi.mock("../api", () => ({ post: vi.fn() }));
vi.mock("../components/ContentPicker", () => ({ default: () => null, useObsah: vi.fn() }));
vi.mock("../store", () => ({ useApp: (select: (state: object) => unknown) => select({ user: { id: 8 } }) }));

it.each([true, false])("restores bonuses before creating a character (Web Locks: %s)", async withLocks => {
  vi.stubGlobal("window", {
    innerWidth: 1200, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
  });
  const legacy = JSON.stringify({
    version: 1, step: 9, roll: null, data: { jmeno: "Ira", pozadi: "Sage", asi_pozadi: { INT: 2, WIS: 1 } },
  });
  const storage = (items: [string, string][] = []) => {
    const values = new Map(items);
    return {
      get length() { return values.size; },
      key: (i: number) => [...values.keys()][i],
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
  };
  vi.stubGlobal("sessionStorage", storage([['mont-character-draft:8:["","","",""]', legacy]]));
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("navigator", { locks: withLocks ? {
    request: async (_: string, options: unknown, callback?: (lock: object) => unknown) =>
      (callback ?? options as (lock: object) => unknown)({}),
  } : undefined });
  let ready = false;
  vi.mocked(useObsah).mockImplementation(kind => (kind === "background" && ready
    ? { isSuccess: true, data: { items: [{ name: "Sage", data: { atributy: ["CON", "INT", "WIS"] } }] } }
    : { isSuccess: false }) as ReturnType<typeof useObsah>);
  vi.mocked(post).mockResolvedValue({ ok: true, url: "/postava" });
  const view = () => <MemoryRouter><PostavaNova /></MemoryRouter>;
  let tree!: ReturnType<typeof create>;
  try {
    await act(async () => { tree = create(view()); });
    const createButton = () => tree.root.findAllByType("button").find(button => button.children.includes("Vytvořit postavu"))!;
    expect(createButton().props.disabled).toBe(true);
    ready = true;
    act(() => tree.update(view()));
    expect(createButton().props.disabled).toBe(false);
    await act(async () => { await createButton().props.onClick(); });
    expect(post).toHaveBeenCalledWith("/api/entities", expect.objectContaining({
      data: expect.objectContaining({ bonusy_pozadi: { INT: 2, WIS: 1 } }),
    }));
  } finally {
    if (tree) act(() => tree.unmount());
    vi.unstubAllGlobals();
  }
});
