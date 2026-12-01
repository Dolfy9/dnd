import { act, create } from "react-test-renderer";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import Prirucka from "./Prirucka";

vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn() }));
vi.mock("../store", () => ({ useApp: () => null, canEditInView: () => false }));

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });

it("opens previously saved Tasha notes with Legacy enabled", () => {
  const notes = "mont-prirucka-anon-poznamky";
  const section = "/prirucka/tcoe/podtridy";
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === notes ? JSON.stringify({ [section]: "Moje poznámka" }) : null });
  vi.mocked(useQuery).mockReturnValue({ data: { kapitoly: [] } } as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  try {
    act(() => { tree = create(<MemoryRouter initialEntries={["/prirucka"]}>
      <Prirucka />
    </MemoryRouter>); });
    expect(tree.root.findAllByType("a").map(a => a.props.href)).toContain(section + "?legacy=true");
  } finally {
    act(() => tree?.unmount());
  }
});

it("returns to the handbook cover when disabling Legacy in Tasha's chapter", () => {
  vi.mocked(useQuery).mockImplementation(({ queryKey }) => ({
    data: queryKey[0] === "prirucka-toc" ? { kapitoly: [] } : {
      kapitola: { nazev: "Tasha" }, sekce: { nazev: "Podtřídy", typ: "legacy" }, toc: [], html: "",
    },
  }) as ReturnType<typeof useQuery>);
  function Location() {
    const { pathname, search } = useLocation();
    return <output>{pathname + search}</output>;
  }
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter initialEntries={["/prirucka/tcoe/podtridy?legacy=true"]}>
    <Location />
    <Routes><Route path="/prirucka/:kap?/:sek?" element={<Prirucka />} /></Routes>
  </MemoryRouter>); });
  const legacy = tree.root.findByProps({ type: "checkbox", checked: true });
  act(() => legacy.props.onChange({ target: { checked: false } }));
  expect(tree.root.findByType("output").children).toEqual(["/prirucka"]);
  act(() => tree.unmount());
});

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
  const card = tree.root.findByType("article");
  expect(card.findAllByProps({ className: "catalog-card-source" })).toHaveLength(0);
  expect(card.findByProps({ title: "Typ: Beast" }).children).toEqual(["Beast"]);
  expect(card.findByProps({ "data-mark": "medal" })).toBeDefined();
  expect(tree.root.findByType("img").props.src).toBe(image);
  act(() => tree.unmount());
});

it("labels and filters the Psion as a playtest class and links to its class page", () => {
  vi.mocked(useQuery).mockImplementation(({ queryKey }) => ({
    data: queryKey[0] === "prirucka-toc" ? { kapitoly: [] } : {
      kapitola: { nazev: "Povolání" }, sekce: { nazev: "Přehled povolání" }, toc: [], html: "",
      polozky: [
        { kind: "class", key: "Psion", name: "Psion", url: "/prirucka/povolani/psion",
          meta: { index_knihy: true, kategorie: "Playtest", hit_die: 6,
            core: { "Primary Ability": "Intelligence", "Saving Throw Proficiencies": "Intelligence and Wisdom" } } },
        { kind: "class", key: "Fighter", name: "Fighter", url: "/prirucka/povolani/fighter",
          meta: { kategorie: "Oficiální", hit_die: 10 } },
      ],
    },
  }) as ReturnType<typeof useQuery>);
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter initialEntries={["/prirucka/povolani/prehled"]}>
    <Routes><Route path="/prirucka/:kap/:sek" element={<Prirucka />} /></Routes>
  </MemoryRouter>); });
  const filter = tree.root.findAllByType("button").find(button => button.children.includes("Playtest"));
  expect(filter).toBeDefined();
  act(() => filter!.props.onClick());
  const card = tree.root.findByType("article");
  expect(card.findAllByProps({ className: "catalog-card-source" })).toHaveLength(0);
  expect(card.findByProps({ "data-mark": "d6" })).toBeDefined();
  expect(card.findByProps({ title: "Hlavní atribut: Intelligence" }).children).toEqual(["Atribut: INT"]);
  expect(card.findByProps({ title: "Záchranné hody: Intelligence and Wisdom" }).children).toEqual(["Hody: INT, WIS"]);
  expect(tree.root.findAllByType("a").some(link => link.props.href === "/prirucka/povolani/psion")).toBe(true);
  expect(tree.root.findAllByType("a").some(link => link.props.href === "/prirucka/povolani/fighter")).toBe(false);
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
