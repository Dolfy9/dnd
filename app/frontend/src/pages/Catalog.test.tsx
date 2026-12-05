import { act, create } from "react-test-renderer";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import Catalog from "./Catalog";
import { get, post } from "../api";

vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn(), useQueryClient: () => ({}) }));
vi.mock("../api", () => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../store", () => ({
  isEditor: () => true,
  useApp: (select: (state: { user: object; previewPlayer: boolean }) => unknown) =>
    select({ user: {}, previewPlayer: false }),
}));
const query = vi.mocked(useQuery);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });
const mount = (kind = "druhy", hash = "") => create(<MemoryRouter initialEntries={[`/katalog/${kind}${hash}`]}><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes></MemoryRouter>);
const response = { data: { items: [{ id: 1, name: "Elf", url: "/p/Elf", obrazky: ["elf.webp"], velikost: "Medium" }], total: 134, pages: 3 }, isLoading: false, error: null };

it("shows Deck of Many Things on cards, in the table and at its canonical detail link", () => {
  const deck = { key: "Mysterious Deck", name: "Mysterious Deck", alias: "Deck of Many Things",
    alias_cs: "Balíček mnoha věcí",
    data: { kategorie: "Wondrous Item", vzacnost: "Legendary", cena: 200000, cena_odhad: "rarity" } };
  query.mockReturnValue({ ...response, data: { total: 3, items: [
    deck, { key: "Deck of Illusions", name: "Deck of Illusions", data: { kategorie: "Wondrous Item", vzacnost: "Uncommon" } },
    { key: "Potion of Healing", name: "Potion of Healing", data: { kategorie: "Potion", vzacnost: "Common" } },
  ] } } as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  act(() => { tree = mount("predmety"); });
  const click = (label: string) => act(() => tree.root.findAllByType("button")
    .find(button => button.children.some(child => typeof child === "string" && child.trim() === label))!.props.onClick());
  click("Magické předměty");
  click("Balíčky karet");
  expect(tree.root.findAllByType("article")).toHaveLength(2);
  for (const value of ["deck of many things", "balíček"]) {
    act(() => tree.root.findByType("input").props.onChange({ target: { value } }));
    const card = tree.root.findByType("article");
    expect(card.findByType("strong").children).toEqual(["Deck of Many Things"]);
    expect(card.findByProps({ className: "catalog-card-subtitle" }).children).toEqual(["SRD: Mysterious Deck"]);
    expect(card.findByProps({ title: "Cena: 200000 GP (odhad dle vzácnosti)" }).children).toEqual(["200000 GP"]);
  }
  click("Tabulka");
  expect(tree.root.findByType("tbody").findByType("button").children).toContain("Deck of Many Things");
  act(() => tree.unmount());
  act(() => { tree = mount("predmety", "#Mysterious%20Deck"); });
  expect(tree.root.findByType("dialog").findByType("h2").children).toEqual(["Deck of Many Things"]);
  act(() => tree.unmount());
});

it("clears the item deep link on close and does not reopen after filtering", () => {
  const deck = { key: "Mysterious Deck", name: "Mysterious Deck", alias: "Deck of Many Things",
    data: { kategorie: "Wondrous Item", vzacnost: "Legendary" } };
  const Location = () => {
    const { search, hash } = useLocation();
    return <output>{search}{hash}</output>;
  };
  const view = () => <MemoryRouter initialEntries={["/katalog/predmety?from=prirucka#Mysterious%20Deck"]}>
    <Location /><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes>
  </MemoryRouter>;
  const setItems = (items: (typeof deck)[]) => query.mockReturnValue({
    ...response, data: { items, total: items.length },
  } as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  setItems([deck]);
  act(() => { tree = create(view()); });
  expect(tree.root.findAllByType("dialog")).toHaveLength(1);
  act(() => tree.root.findByType("dialog").props.onClose());
  expect(tree.root.findByType("output").children.join("")).toBe("?from=prirucka");
  setItems([]);
  act(() => tree.update(view()));
  setItems([{ ...deck }]);
  act(() => tree.update(view()));
  expect(tree.root.findAllByType("dialog")).toHaveLength(0);
  act(() => tree.unmount());
});

it("publishes the clicked rule detail as a shareable URL", () => {
  const row = { key: "Acid Splash", name: "Acid Splash", data: {} };
  query.mockReturnValue({ ...response, data: { items: [row], total: 1 } } as ReturnType<typeof useQuery>);
  const Location = () => <output>{useLocation().hash}</output>;
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<MemoryRouter initialEntries={["/katalog/kouzla"]}>
      <Location /><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes>
    </MemoryRouter>);
  });
  act(() => tree.root.findAllByType("button").find(button => button.props.className === "catalog-card-open")!.props.onClick());
  expect(tree.root.findByType("output").children).toEqual(["#Acid%20Splash"]);
  expect(tree.root.findByType("dialog").findByType("h2").children).toEqual(["Acid Splash"]);
  act(() => tree.unmount());
});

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
  const items = Array.from({ length: 51 }, (_, i) => ({ id: i, name: `Elf ${i}`, url: `/p/Elf-${i}`, zdroj: `Zdroj ${i}` }));
  query.mockReturnValue({ ...response, data: { items, total: items.length, pages: 2 } } as ReturnType<typeof useQuery>);
  act(() => tree!.update(<MemoryRouter initialEntries={["/katalog/druhy"]}><Routes><Route path="/katalog/:kind" element={<Catalog />} /></Routes></MemoryRouter>));
  act(() => tree!.root.findByType("select").props.onChange({ target: { value: "3" } }));
  act(() => button("Vzestupně ↑").props.onClick());
  const buttons = tree!.root.findAllByType("button");
  act(() => buttons[buttons.length - 1].props.onClick());
  expect(tree!.root.findByType("article").findByType("strong").children).toEqual(["Elf 0"]);
  const opts = query.mock.calls[query.mock.calls.length - 1][0];
  expect(opts.queryKey).toEqual(["catalog", "druhy", "Elf"]);
  (opts.queryFn as () => unknown)();
  expect(get).toHaveBeenCalledWith("/api/catalog/druhy?q=Elf");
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

it.each([
  ["bestiar", "", "", "", ""],
  ["predmety", "Wondrous Item", "Uncommon", "wondrous", "Uncommon"],
  ["predmety", "  wOnDrOuS iTeM  ", "very rare", "wondrous", "Very Rare"],
  ["predmety", "Scroll", "vArIeS", "scroll", "Varies"],
  ["predmety", "Wondrous Item", "Unknown Rarity", "wondrous", "Unknown Rarity"],
  ["predmety", "unlisted type", "unlisted rarity", "", ""],
])("opens a cited index card without fetching full rules in %s (%s, %s)", async (kind, category, rarity, typeOption, rarityOption) => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  const monster = kind === "bestiar";
  const name = monster ? "Aarakocra Aeromancer" : "Alchemy Jug";
  const url = monster ? "https://www.dndbeyond.com/monsters/5194864-aarakocra-aeromancer"
    : "https://www.dndbeyond.com/magic-items/9228343-alchemy-jug";
  query.mockReturnValue({ ...response, data: { total: 1, items: [{
    key: name, name, data: {
      index_knihy: true, zdroj: monster ? "Monster Manual (2025)" : "Dungeon Master's Guide (2024)",
      strana: monster ? 10 : 227, url,
      ...(monster ? { typ: "Elemental", velikost: "Medium", cr: "4" }
        : { kategorie: category, vzacnost: rarity, attunement: false }),
    },
  }] } } as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  act(() => { tree = mount(kind); });
  const button = (text: string) => tree.root.findAllByType("button").find(b => b.children.includes(text));
  const card = tree.root.findByType("article");
  expect(card.findAllByProps({ className: "catalog-card-source" })).toHaveLength(0);
  const facts = card.findByProps({ className: "catalog-card-facts" });
  expect(facts.findAllByType("span").slice(1).flatMap(span => span.children))
    .toEqual(monster ? ["Elemental", "Medium"] : [category.trim(), "Naladění: ne"]);
  if (monster) expect(card.findByProps({ "data-mark": "medal" })).toBeDefined();
  if (rarity) expect(card.findByProps({ "data-mark": "gem" })).toBeDefined();
  act(() => card.findByType("button").props.onClick());
  const dialog = tree.root.findByType("dialog");
  expect(dialog.findByType("p").children[0]).toBe("Plný text v knize");
  expect(dialog.findByType("a").props.href).toBe(url);
  expect(JSON.stringify(tree.toJSON())).toContain(monster ? "str. 10" : "str. 227");
  expect(query.mock.calls[query.mock.calls.length - 1][0].enabled).toBe(false);
  if (monster) {
    expect(button("Vytvořit vlastní předmět")).toBeUndefined();
  } else {
    act(() => button("Vytvořit vlastní předmět")!.props.onClick());
    expect(tree.root.findAllByType("input").some(input => input.props.value === name)).toBe(true);
    vi.mocked(post).mockRejectedValueOnce(new Error("Test zastavil zápis"));
    await act(async () => { await button("Vytvořit")!.props.onClick(); });
    expect(post).toHaveBeenCalledWith("/api/entities", {
      type: "predmet", dir: "18_Predmety", name, template: "_Sablony/Sablona_Predmet.md",
      data: { nazev: name, typ: typeOption, vzacnost: rarityOption, naladeni: false, text: "" },
    });
  }
  act(() => tree.unmount());
});
