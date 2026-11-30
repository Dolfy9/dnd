import { act, create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CatalogView, { sortCatalog } from "./CatalogView";

afterEach(() => vi.unstubAllGlobals());

it("sorts spell ranges by feet, placing special ranges sensibly in both directions", () => {
  const items = ["1 mile", "500 feet", "Unlimited", "Touch", "Self (15-foot Cone)", "Sight", "60 ft.", "Special"];
  const column = { label: "Dosah", value: (value: string) => value, sort: "distance" as const };
  expect(sortCatalog(items, column, false)).toEqual(["Self (15-foot Cone)", "Touch", "60 ft.", "500 feet", "1 mile", "Sight", "Unlimited", "Special"]);
  expect(sortCatalog(items, column, true)).toEqual(["Unlimited", "Sight", "1 mile", "500 feet", "60 ft.", "Touch", "Self (15-foot Cone)", "Special"]);
});

it("sorts fractions, levels, coin values and Czech names", () => {
  const sorted = (items: string[], sort?: "number" | "level" | "cost", desc = false) =>
    sortCatalog(items, { label: "Hodnota", value: x => x, sort }, desc);
  expect(sorted(["", "2", "1/2", "1/8", "1/4", "0"], "number")).toEqual(["0", "1/8", "1/4", "1/2", "2", ""]);
  expect(sorted(["", "2", "1/2", "1/8"], "number", true)).toEqual(["2", "1/2", "1/8", ""]);
  expect(sorted(["Level 10", "Level 2", "Cantrip"], "level")).toEqual(["Cantrip", "Level 2", "Level 10"]);
  expect(sorted(["2 gp", "3 sp", "1,5", "4 cp", "10"], "cost")).toEqual(["4 cp", "3 sp", "1,5", "2 gp", "10"]);
  expect(sorted(["Chrt", "Čáp", "Cvrček", "Havran", "Ibis"])).toEqual(["Cvrček", "Čáp", "Havran", "Chrt", "Ibis"]);
});

it("persists table mode and sorts the full collection before slicing pages", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  const open = vi.fn();
  const items = [{ name: "A", cr: "1/2" }, { name: "B", cr: "2" }, { name: "C", cr: "1/8" }];
  const view = () => <MemoryRouter><CatalogView storageKey="bestiary-test" items={items} pageSize={1}
    columns={[{ label: "Název", value: row => row.name }, { label: "CR", value: row => row.cr, sort: "number" }]}
    describe={row => ({ id: row.name, title: row.name, open, images: ["/A.webp", "/B.webp"] })} /></MemoryRouter>;
  let tree!: ReturnType<typeof create>;
  const click = (label: string) => act(() => tree.root.findAllByType("button").find(b => b.children.includes(label))!.props.onClick());
  const name = () => tree.root.findByType("tbody").findAllByType("td")[0].findByType("button").children[0];
  act(() => { tree = create(view()); });
  expect(tree.root.findByType("img").props.src).toBe("/A.webp");
  act(() => tree.root.findByProps({ "aria-label": "Další obrázek: A" }).props.onClick());
  expect(tree.root.findByType("img").props.src).toBe("/B.webp");
  click("Tabulka");
  expect(name()).toBe("A");
  click("CR");
  expect(name()).toBe("C");
  expect(tree.root.findAllByType("th")[1].props["aria-sort"]).toBe("ascending");
  click("CR");
  expect(name()).toBe("B");
  expect(tree.root.findAllByType("th")[1].props["aria-sort"]).toBe("descending");
  click("B");
  expect(open).toHaveBeenCalledOnce();
  act(() => tree.unmount());
  act(() => { tree = create(view()); });
  expect(name()).toBe("A");
  act(() => tree.unmount());
});
