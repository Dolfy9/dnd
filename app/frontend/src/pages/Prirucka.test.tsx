import { act, create } from "react-test-renderer";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import Prirucka from "./Prirucka";

vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn() }));
vi.mock("../store", () => ({ useApp: () => null, isEditor: () => false }));

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it("marks a book-only animal in the handbook cards", () => {
  const image = "/repo/web/assets/srd/obrazky/bestiar/Netvor_Giant_Squid.webp";
  vi.mocked(useQuery).mockImplementation(({ queryKey }) => ({
    data: queryKey[0] === "prirucka-toc" ? { kapitoly: [] } : {
      kapitola: { nazev: "Statbloky tvorů" }, sekce: { nazev: "Zvířata" }, toc: [], html: "",
      polozky: [{ kind: "monster", key: "Giant Squid", name: "Giant Squid", nahledy: [image],
        meta: { index_knihy: true, typ: "Beast", cr: "6" } }],
    },
  }) as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter initialEntries={["/prirucka/tvorove/zvirata"]}>
    <Routes><Route path="/prirucka/:kap/:sek" element={<Prirucka />} /></Routes>
  </MemoryRouter>); });
  const card = tree.root.findByProps({ className: "catalog-card-source" });
  expect(card.children).toEqual(["Plný text v knize"]);
  expect(tree.root.findByType("img").props.src).toBe(image);
  act(() => tree.unmount());
});

it("returns to the first handbook results page when the language or query changes", () => {
  vi.useFakeTimers();
  const searchKeys: unknown[][] = [];
  vi.mocked(useQuery).mockImplementation(({ queryKey, enabled }) => {
    let data: unknown;
    if (queryKey[0] === "prirucka-toc") {
      data = { kapitoly: [] };
    } else if (queryKey[0] === "prirucka") {
      data = { kapitola: { nazev: "Hraní hry" }, sekce: { nazev: "Rhythm of Play" }, toc: [], html: "" };
    } else if (enabled !== false) {
      searchKeys.push([...queryKey]);
      const [, q, offset, lang] = queryKey;
      const total = lang === "cs" ? 30 : 5;
      const items = Number(offset) < total ? [{ url: "/prirucka", nazev: `Výsledek ${q}`, kontext: "" }] : [];
      data = { items, total };
    }
    return { data, isPending: !data } as ReturnType<typeof useQuery>;
  });
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter initialEntries={["/prirucka/hra/rhythm-of-play"]}>
    <Routes><Route path="/prirucka/:kap/:sek" element={<Prirucka />} /></Routes>
  </MemoryRouter>); });
  const click = (name: string) => act(() => {
    tree.root.findAllByType("button").find(b => b.children.includes(name))!.props.onClick();
  });
  const search = (value: string) => {
    act(() => tree.root.findByProps({ id: "pr-hledat" }).props.onChange({ target: { value } }));
    act(() => { vi.advanceTimersByTime(200); });
  };

  search("kouzlo");
  click("Další");
  expect(searchKeys[searchKeys.length - 1]).toEqual(["prirucka-hledat", "kouzlo", 25, "cs"]);
  click("EN");
  expect(searchKeys.filter(key => key[3] === "en")).toEqual([["prirucka-hledat", "kouzlo", 0, "en"]]);
  expect(JSON.stringify(tree.toJSON())).not.toContain("Nic nenalezeno.");
  click("CS");
  click("Další");
  search("fireball");
  expect(searchKeys[searchKeys.length - 1]).toEqual(["prirucka-hledat", "fireball", 0, "cs"]);
  act(() => tree.unmount());
});
