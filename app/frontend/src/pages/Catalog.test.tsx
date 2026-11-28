import { act, create } from "react-test-renderer";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import Catalog from "./Catalog";
import { get } from "../api";

vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn() }));
vi.mock("../api", () => ({ get: vi.fn() }));
const query = vi.mocked(useQuery);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });
const mount = () => create(<MemoryRouter initialEntries={["/katalog/druhy"]}><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes></MemoryRouter>);
const response = { data: { items: [{ id: 1, name: "Elf", url: "/p/Elf", obrazky: ["elf.webp"], velikost: "Medium" }], total: 134, pages: 3 }, isLoading: false, error: null };

it("defaults to cards, persists table choice, and shares search, sort and paging", () => {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) });
  query.mockReturnValue(response as ReturnType<typeof useQuery>);
  let tree: ReturnType<typeof create>;
  act(() => { tree = mount(); });
  expect(tree!.root.findAllByType("article")).toHaveLength(1);
  const button = (text: string) => tree!.root.findAllByType("button").find(b => b.children.includes(text))!;
  act(() => button("Tabulka").props.onClick());
  expect(tree!.root.findAllByType("table")).toHaveLength(1);
  expect(values.get("druhy-view")).toBe("table");
  act(() => tree!.unmount());
  act(() => { tree = mount(); });
  expect(tree!.root.findAllByType("table")).toHaveLength(1);
  act(() => button("Karty").props.onClick());
  act(() => tree!.root.findByType("input").props.onChange({ target: { value: "Elf" } }));
  act(() => { vi.advanceTimersByTime(250); });
  act(() => tree!.root.findByType("select").props.onChange({ target: { value: "zdroj" } }));
  act(() => button("Vzestupně ↑").props.onClick());
  const buttons = tree!.root.findAllByType("button");
  act(() => buttons[buttons.length - 1].props.onClick());
  const opts = query.mock.calls[query.mock.calls.length - 1][0];
  expect(opts.queryKey).toEqual(["catalog", "druhy", "Elf", "zdroj", "desc", 2]);
  (opts.queryFn as () => unknown)();
  expect(get).toHaveBeenCalledWith("/api/catalog/druhy?q=Elf&sort=zdroj&order=desc&page=2&size=50");
  act(() => tree!.unmount());
});

it("works when storage is unavailable, and displays empty, loading and error states", () => {
  vi.stubGlobal("localStorage", { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } });
  let tree: ReturnType<typeof create>;
  query.mockReturnValue({ ...response, data: { items: [], total: 0, pages: 1 } } as ReturnType<typeof useQuery>);
  act(() => { tree = mount(); });
  expect(JSON.stringify(tree!.toJSON())).toContain("Nic nenalezeno.");
  query.mockReturnValue({ ...response, data: undefined, isLoading: true } as ReturnType<typeof useQuery>);
  act(() => tree!.update(<MemoryRouter><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes></MemoryRouter>));
  expect(JSON.stringify(tree!.toJSON())).toContain("Načítám…");
  query.mockReturnValue({ ...response, error: new Error("Chyba serveru") } as ReturnType<typeof useQuery>);
  act(() => tree!.update(<MemoryRouter><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes></MemoryRouter>));
  expect(JSON.stringify(tree!.toJSON())).toContain("Chyba serveru");
  act(() => tree!.unmount());
});
