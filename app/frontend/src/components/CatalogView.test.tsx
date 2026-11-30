import { act, create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CatalogView, { sortCatalog } from "./CatalogView";
import CatalogPictogram from "./CatalogPictogram";
import { catalogCategory } from "./catalogCategories";
import { catalogColumns, type CatalogValues } from "./catalogColumns";

afterEach(() => vi.unstubAllGlobals());

it("places the die value inside a distinct polyhedral silhouette and leaves unknown values unlabeled by a shape", () => {
  let tree!: ReturnType<typeof create>;
  const values = ["d6", "8", "d10", "12"];
  act(() => { tree = create(<>{values.map(value => <CatalogPictogram key={value} mark="die" value={value} />)}
    <CatalogPictogram mark="die" value="neověřeno" /></>); });
  const dice = tree.root.findAllByType("svg");
  expect(dice.map(svg => svg.props["data-mark"])).toEqual(["d6", "d8", "d10", "d12"]);
  expect(dice.map(svg => svg.findByType("text").children[0])).toEqual(["6", "8", "10", "12"]);
  expect(new Set(dice.map(svg => svg.findAllByType("path")[0].props.d)).size).toBe(4);
  act(() => tree.unmount());
});

it("filters CR-sorted cards and tables by creature type and remembers that choice across reloads", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  const items = [
    { name: "Wolf", typ: "beast", cr: 1 },
    { name: "Bats", typ: "Swarm of Tiny Beasts", cr: "1/4" },
    { name: "Goblin", typ: "humanoid", cr: "1/4" },
    { name: "Owlbear", typ: "monstrosity", cr: 3 },
  ];
  const view = (rows = items, linked = "") => <MemoryRouter><CatalogView storageKey="creature-categories" items={rows}
    columns={catalogColumns<(typeof items)[number]>("monster", "Netvor", r => r.name, r => r)}
    category={catalogCategory<(typeof items)[number]>("monster", r => r)} showRegardless={r => r.name === linked}
    describe={r => ({ id: r.name, title: r.name })} /></MemoryRouter>;
  let tree!: ReturnType<typeof create>;
  const button = (label: string) => tree.root.findAllByType("button").find(b => b.children.includes(label))!;
  const titles = () => tree.root.findAllByType("strong").map(el => el.children[0]);
  act(() => { tree = create(view()); });
  expect(button("Zvířata").findByType("span").children).toEqual(["2"]);
  act(() => button("Zvířata").props.onClick());
  expect(titles()).toEqual(["Bats", "Wolf"]);
  act(() => button("Tabulka").props.onClick());
  act(() => button("CR").props.onClick());
  expect(tree.root.findByType("tbody").findAllByType("tr")).toHaveLength(2);
  expect(tree.root.findByType("tbody").findAllByType("tr")[0].findAllByType("td")[0].findByType("span").children).toEqual(["Bats"]);
  act(() => tree.unmount());
  act(() => { tree = create(view([items[2]])); });
  expect(button("Zvířata").props["aria-pressed"]).toBe(true);
  expect(button("Zvířata").findByType("span").children).toEqual(["0"]);
  expect(tree.root.findAllByType("tbody")).toHaveLength(0);
  act(() => tree.update(view([items[2]], "Goblin")));
  expect(tree.root.findByType("tbody").findAllByType("tr")).toHaveLength(1);
  act(() => tree.unmount());
});

it.each(["druhy", "species"])("groups qualified creature types under the base type in %s", kind => {
  const category = catalogCategory<CatalogValues>(kind, row => row)!;
  expect(category.value({ typ: "Humanoid (Goblinoid)" })).toBe("Humanoid");
  expect(category.value({ typ: "Humanoid; působí na něj i efekty mířící na Plants" })).toBe("Humanoid");
  expect(category.value({ typ: "Humanoid" })).toBe("Humanoid");
  expect(category.value({ typ: "Construct" })).toBe("Construct");
  expect(category.value({ typ: "neověřeno" })).toBe("neověřeno");
});

it("uses the custom item template type when no SRD category or type is present", () => {
  const category = catalogCategory<CatalogValues>("item", row => row)!;
  expect(category.value({ typ: "wondrous", vlastni: true })).toBe("wondrous");
  expect(category.value({ kategorie: "Martial Melee Weapons", druh: "weapon" })).toBe("Martial Melee Weapons");
  expect(category.value({ typ: " " })).toBe("Ostatní");
});

it("combines differently cased category labels and restores a previously saved variant", () => {
  const storage = new Map([["catalog-category:item-categories", " potion "]]);
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  const items = [
    { name: "Custom Potion", typ: " potion " },
    { name: "Potion of Healing", kategorie: "Potion" },
    { name: "Longsword", druh: "weapon" },
  ];
  type Item = (typeof items)[number];
  const view = (rows: Item[]) => <MemoryRouter><CatalogView storageKey="item-categories" items={rows}
    columns={catalogColumns<Item>("item", "Předmět", r => r.name, r => r)} category={catalogCategory<Item>("item", r => r)}
    describe={r => ({ id: r.name, title: r.name })} /></MemoryRouter>;
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(view(items)); });
  const group = tree.root.findByProps({ "aria-label": "Kategorie předmětu" });
  const buttons = group.findAllByType("button");
  expect(buttons.map(button => String(button.children[0]).trim())).toEqual(["Vše", "Potion", "weapon"]);
  expect(buttons[1].props["aria-pressed"]).toBe(true);
  expect(buttons[1].findByType("span").children).toEqual(["2"]);
  expect(tree.root.findAllByType("strong").map(el => el.children[0])).toEqual(["Custom Potion", "Potion of Healing"]);
  act(() => tree.update(view([items[0]])));
  expect(tree.root.findAllByType("strong").map(el => el.children[0])).toEqual(["Custom Potion"]);
  act(() => tree.unmount());
});

it("combines magic item families and rarity while keeping mundane gear separate", () => {
  const items = [
    { name: "Mysterious Deck", kategorie: "Wondrous Item", vzacnost: "Legendary" },
    { name: "Deck of Illusions", kategorie: "Wondrous Item", vzacnost: "Uncommon" },
    { name: "Custom Deck", typ: "wondrous", vzacnost: " uncommon " },
    { name: "Ioun Stone", kategorie: "Wondrous Item" },
    { name: "Spell Scroll", kategorie: "Scroll" },
    { name: "Case, Map or Scroll", kategorie: "Scroll" },
  ];
  type Item = (typeof items)[number];
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter><CatalogView storageKey="magic-test" items={items}
    columns={catalogColumns<Item>("item", "Předmět", r => r.name, r => r)}
    category={catalogCategory<Item>("item", r => r, r => r.name)}
    describe={r => ({ id: r.name, title: r.name })} /></MemoryRouter>); });
  const click = (label: string) => act(() => tree.root.findAllByType("button")
    .find(button => button.children.some(child => typeof child === "string" && child.trim() === label))!.props.onClick());
  const names = () => tree.root.findAllByType("strong").map(el => el.children[0]);
  click("Běžná výbava");
  expect(names()).toEqual(["Case, Map or Scroll"]);
  click("Magické předměty");
  expect(names()).toHaveLength(5);
  click("Ioun Stones");
  expect(names()).toEqual(["Ioun Stone"]);
  click("Svitky");
  expect(names()).toEqual(["Spell Scroll"]);
  click("Balíčky karet");
  click("Uncommon");
  expect(names()).toEqual(["Custom Deck", "Deck of Illusions"]);
  click("Legendary");
  expect(names()).toEqual(["Mysterious Deck"]);
  act(() => tree.unmount());
});

it("keeps a custom item with variable rarity in the magic catalog", () => {
  const category = catalogCategory<CatalogValues>("item", row => row, row => String(row.nazev))!;
  expect(category.item?.({ nazev: "Custom Scroll", typ: "scroll", vzacnost: "Varies" }))
    .toEqual({ magic: true, rarity: "Varies", family: "Svitky" });
});

it("includes the base Potion of Healing under Common without assigning the whole family a rarity", () => {
  const category = catalogCategory<CatalogValues>("item", row => row, row => String(row.nazev))!;
  const healing = { nazev: "Potion of Healing", kategorie: "Potion", vzacnost: "" };
  expect(category.item?.(healing)).toEqual({ magic: true, rarity: "Common", family: "Lektvary" });
  expect(category.item?.({ ...healing, nazev: "Potions of Healing" })?.rarity).toBe("Různá vzácnost");
  expect(category.item?.({ ...healing, vzacnost: "Rare" })?.rarity).toBe("Rare");
});

it("displays and sorts derived rarity in the item table", () => {
  const potion = { name: "Potion of Healing", vzacnost: "" };
  const other = { name: "Deck of Illusions", vzacnost: "Uncommon" };
  const mundane = { name: "Longsword", vzacnost: "" };
  const column = catalogColumns<typeof potion>("item", "Předmět", r => r.name, r => r)
    .find(col => col.label === "Vzácnost")!;
  expect(column.value(potion)).toBe("Common");
  expect(sortCatalog([mundane, other, potion], column, false)).toEqual([potion, other, mundane]);
  expect(sortCatalog([potion, mundane, other], column, true)).toEqual([other, potion, mundane]);
});

it("displays and sorts SRD and custom item weights and keeps false attunement values", () => {
  const custom = { name: "Custom", hmotnost: 2, naladeni: true };
  const srd = { name: "SRD", vaha: 10, attunement: false, naladeni: true };
  const columns = catalogColumns<typeof custom | typeof srd>("item", "Název", row => row.name, row => row);
  const weight = columns.find(c => c.label === "Váha (lb.)")!;
  const attunement = columns.find(c => c.label === "Attunement")!;
  expect(weight.value(custom)).toBe(2);
  expect(sortCatalog([srd, custom], weight, false)).toEqual([custom, srd]);
  expect(attunement.value(custom)).toBe("Ano");
  expect(attunement.value(srd)).toBe("Ne");
  expect(attunement.value({ ...custom, naladeni: false })).toBe("Ne");
});

it("sorts spell ranges by feet, placing special ranges sensibly in both directions", () => {
  const items = ["1 mile", "500 feet", "Unlimited", "Touch", "Self (15-foot Cone)", "Sight", "60 ft.", "Special"];
  const column = catalogColumns<string>("spell", "Kouzlo", value => value, dosah => ({ dosah })).find(c => c.label === "Dosah")!;
  expect(sortCatalog(items, column, false)).toEqual(["Self (15-foot Cone)", "Touch", "60 ft.", "500 feet", "1 mile", "Sight", "Unlimited", "Special"]);
  expect(sortCatalog(items, column, true)).toEqual(["Unlimited", "Sight", "1 mile", "500 feet", "60 ft.", "Touch", "Self (15-foot Cone)", "Special"]);
});

it("sorts species by lifespan, not age of maturity or the wording of the description", () => {
  const dwarf = { name: "Dwarf", delka_zivota: "dospívá jako člověk, za mladého je považován do 50 let a průměrně žije asi 350 let" };
  const halfling = { name: "Halfling", delka_zivota: "dospívá kolem 20 let a obvykle žije do poloviny druhého století, přibližně 150 let" };
  const elf = { name: "Elf", delka_zivota: "asi 750 let; dospělost přibližně kolem 100 let ve starší 5e tradici" };
  const human = { name: "Human", delka_zivota: "dospívá v pozdním dospívání a žije méně než století" };
  const warforged = { name: "Warforged", delka_zivota: "běžný věk 2–30 let; maximální délka života není známa a nejsou pozorovány známky stárnutí" };
  const khoravar = { name: "Khoravar", delka_zivota: "starší Half-Elf pravidlo uvádí, že se často dožívají více než 180 let; Khoravar zdroj přesný věk nestanoví" };
  const unknown = { name: "Unknown", delka_zivota: "dospívá kolem 10 let; přesný věk dožití není znám" };
  const unlimited = { name: "Construct", delka_zivota: "běžný věk 20 let; může žít neomezeně" };
  const missing = [warforged, khoravar, unknown, unlimited];
  const items = [elf, dwarf, ...missing, halfling, human];
  for (const kind of ["druhy", "species"]) {
    const lifespan = catalogColumns<(typeof items)[number]>(kind, "Druh", r => r.name, r => r)
      .find(c => c.label === "Délka života")!;
    expect(lifespan.value(dwarf)).toBe(dwarf.delka_zivota);
    expect(lifespan.sortValue?.(human)).toBe(100);
    expect(missing.map(row => lifespan.sortValue?.(row))).toEqual(missing.map(() => undefined));
    expect(sortCatalog(items, lifespan, false)).toEqual([human, halfling, dwarf, elf, ...missing]);
    expect(sortCatalog(items, lifespan, true)).toEqual([elf, dwarf, halfling, human, ...missing]);
  }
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

it("labels compact monster card badges and makes the extra table fields sortable", () => {
  const items = [{ name: "Aboleth", hp: 150, cr: 10, ac: 17, xp: 5900, rychlost: { walk: 10, swim: 40 }, typ: "aberration" }];
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<MemoryRouter><CatalogView storageKey="monster-test" items={items}
    columns={catalogColumns<(typeof items)[number]>("monster", "Netvor", r => r.name, r => r)}
    describe={r => ({ id: r.name, title: r.name, open: vi.fn() })} /></MemoryRouter>); });
  const article = tree.root.findByType("article");
  expect(article.props.className).toContain("catalog-card-compact");
  const reveal = article.findByProps({ className: "catalog-card-reveal" });
  const badges = reveal.findAllByProps({ className: "chip" });
  expect(badges.find(b => b.findByType("b").children[0] === "HP")?.children[2]).toBe("150");
  expect(badges.find(b => b.findByType("b").children[0] === "Rychlost")?.children[2]).toBe("10 ft. (walk), 40 ft. (swim)");
  const marks = article.findByProps({ className: "catalog-card-marks" });
  expect(marks.findAllByType("svg").map(svg => svg.props["data-mark"])).toEqual(["medal", "heart", "shield"]);
  expect(marks.findAllByType("small").map(label => label.children[0])).toEqual(["CR", "HP", "AC"]);
  const control = article.findByType("button");
  expect(article.findByProps({ id: control.props["aria-describedby"] }).children[0]).toContain("CR: 10; HP: 150; AC: 17");
  expect(article.findByProps({ className: "catalog-placeholder" }).props["aria-hidden"]).toBe("true");
  act(() => tree.root.findAllByType("button").find(b => b.children.includes("Tabulka"))!.props.onClick());
  const headers = tree.root.findAllByType("th");
  for (const label of ["Netvor", "Typ", "Velikost", "Přesvědčení", "Rychlost", "XP"]) {
    const button = headers.map(th => th.findByType("button")).find(b => b.children.includes(label));
    expect(button?.props.onClick).toBeTypeOf("function");
  }
  const speed = headers.find(th => th.findByType("button").children.includes("Rychlost"))!;
  act(() => speed.findByType("button").props.onClick());
  expect(speed.props["aria-sort"]).toBe("ascending");
  expect(JSON.stringify(tree.toJSON())).toContain("10 ft. (walk), 40 ft. (swim)");
  act(() => tree.unmount());
});

it("exposes spell components, duration, ritual, concentration and classes as columns", () => {
  const detection = { name: "Detect Magic", cas: "Action or Ritual", trvani: "Concentration, up to 10 minutes", slozky: "V, S", tridy: ["Wizard"] };
  const fireball = { name: "Fireball", cas: "Action", trvani: "Instantaneous" };
  const list = catalogColumns<typeof detection | typeof fireball>("spell", "Kouzlo", x => x.name, x => x);
  const value = (label: string, row: typeof detection | typeof fireball) => list.find(c => c.label === label)?.value(row);
  expect(value("Složky", detection)).toBe("V, S");
  expect(value("Trvání", detection)).toContain("10 minutes");
  expect(value("Povolání", detection)).toEqual(["Wizard"]);
  for (const label of ["Concentration", "Ritual"]) {
    expect(value(label, detection)).toBe("Ano");
    expect(value(label, fireball)).toBe("Ne");
  }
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
  expect(tree.root.findByType("article").props.className).toContain("kampan-card");
  expect(tree.root.findByType("img").props.className).toBe("cover");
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
