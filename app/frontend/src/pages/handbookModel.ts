export const BOOK = "/prirucka-hrace";

export const CHAPTERS = [
  { id: "hrani-hry", label: "1", title: "Hraní hry", subtitle: "Hody, akce, průzkum, boj a léčení", prose: "pravidla_hry" },
  { id: "tvorba-postavy", label: "2", title: "Tvorba postavy", subtitle: "Tvorba krok za krokem a postup na vyšší úrovně", prose: "tvorba_postavy" },
  { id: "povolani", label: "3", title: "Povolání", subtitle: "Dvanáct povolání a jejich podtřídy" },
  { id: "puvod-postavy", label: "4", title: "Původ postavy", subtitle: "Pozadí a druhy" },
  { id: "odbornosti", label: "5", title: "Odbornosti a talenty", subtitle: "Origin, General, Fighting Style a Epic Boon" },
  { id: "vybaveni", label: "6", title: "Vybavení", subtitle: "Zbraně, zbroje, nástroje, výstroj a dopravní prostředky" },
  { id: "kouzla", label: "7", title: "Kouzla", subtitle: "Pravidlové pojmy, seznamy povolání a popisy kouzel" },
  { id: "multiverzum", label: "A", title: "Multiverzum", subtitle: "Dodatek A · roviny existence" },
  { id: "tvorove", label: "B", title: "Statistiky tvorů", subtitle: "Dodatek B · výběr statbloků ze SRD" },
  { id: "glosar", label: "C", title: "Glosář pravidel", subtitle: "Dodatek C · pravidlové pojmy a stavy" },
] as const;

export const KINDS = ["class", "subclass", "background", "species", "feat", "item", "spell", "monster", "glossary"] as const;
export type RuleKind = (typeof KINDS)[number];
export type RuleData = Record<string, unknown>;
export type Rule = { key: string; name: string; data: RuleData; vlastni?: boolean };
export type Catalogues = Partial<Record<RuleKind, Rule[]>>;
export type Entry = Rule & { kind: RuleKind };
export type Section = { id: string; title: string; entries?: Entry[]; children?: Section[]; links?: Entry[] };
export type SearchPage = { href: string; title: string; context: string; text: string };

const RULE_CHAPTER: Record<RuleKind, string> = {
  class: "povolani", subclass: "povolani", background: "puvod-postavy", species: "puvod-postavy",
  feat: "odbornosti", item: "vybaveni", spell: "kouzla", monster: "tvorove", glossary: "glosar",
};

export const chapterHref = (chapter: string, id?: string) => BOOK + "/" + chapter + (id ? "#" + encodeURIComponent(id) : "");
export const entryId = (entry: Entry) => entry.kind + "-" + entry.key;
export const entryHref = (entry: Entry) => chapterHref(RULE_CHAPTER[entry.kind], entryId(entry));
export const classSpellId = (name: string) => "seznam-" + name;

export const asRecord = (value: unknown): RuleData =>
  value && typeof value === "object" && !Array.isArray(value) ? value as RuleData : {};

export function valueText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(valueText).filter(Boolean).join(", ");
  return Object.entries(asRecord(value)).map(([name, value]) => name + ": " + valueText(value)).join("; ");
}

export function spellClasses(spell: Rule): string[] {
  return valueText(spell.data.tridy).split(",").map((name) => name.trim()).filter(Boolean);
}

export function translated(text: string, dictionary: Record<string, string>): string {
  return text.split("\n").map((line) => dictionary[line.trim()] || line).join("\n");
}

const sampleCreatures = new Set([
  "Bat", "Cat", "Crab", "Deer", "Eagle", "Frog", "Giant Badger", "Giant Crab", "Giant Spider",
  "Hawk", "Owl", "Poisonous Snake", "Rat", "Raven", "Spider", "Weasel", "Wolf",
]);

function handbookEntry(kind: RuleKind, entry: Rule): boolean {
  if (entry.vlastni || entry.data.legacy) return false;
  if (kind === "item") return entry.data.druh === "běžný";
  if (kind === "monster") return sampleCreatures.has(entry.name);
  if (kind === "glossary") return true;
  return /^Player['’]s Handbook(?: \(2024\))?$/.test(valueText(entry.data.zdroj));
}

export function buildHandbook(catalogues: Catalogues) {
  const catalogue = (kind: RuleKind): Entry[] => (catalogues[kind] || [])
    .filter((entry) => handbookEntry(kind, entry))
    .map((entry) => ({ ...entry, kind }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  const classes = catalogue("class");
  const subclasses = catalogue("subclass");
  const spells = catalogue("spell");
  const glossary = catalogue("glossary");
  const feats = catalogue("feat");
  const items = catalogue("item");
  const conditions = glossary.filter(({ name, data }) =>
    data.stitek === "Condition" || ["Deafened", "Incapacitated", "Paralyzed"].includes(name));
  const spellTerms = new Set(["Concentration", "Magic", "Ritual", "Spell", "Spell Attack", "Spellcasting Focus"]);
  const byCategories = (...categories: string[]) => items.filter(({ data }) => categories.includes(valueText(data.kategorie)));
  const equipment: Section[] = [
    { id: "zbrane", title: "Zbraně", entries: byCategories("Weapon", "Ammunition") },
    { id: "zbroje", title: "Zbroje", entries: byCategories("Armor") },
    { id: "nastroje", title: "Nástroje", entries: byCategories("Tools") },
    { id: "vystroj", title: "Výstroj dobrodruhů", entries: byCategories("Adventuring Gear", "Equipment Pack", "Spellcasting Focus", "Potion", "Scroll", "Wondrous Item") },
    { id: "doprava", title: "Jízdní zvířata a vozidla", entries: byCategories("Mount", "Land Vehicle", "Waterborne Vehicle") },
  ];
  const sections: Record<string, Section[]> = {
    povolani: classes.map((entry) => ({
      id: entryId(entry), title: entry.name, entries: [entry],
      children: [{ id: "podtridy-" + entry.key, title: "Podtřídy", entries: subclasses.filter(({ data }) => data.trida === entry.key) }],
    })),
    "puvod-postavy": [
      { id: "pozadi", title: "Pozadí", entries: catalogue("background") },
      { id: "druhy", title: "Druhy", entries: catalogue("species") },
    ],
    odbornosti: [
      ["puvodni", "Talenty původu", "Origin"],
      ["obecne", "Obecné talenty", "General"],
      ["bojove-styly", "Bojové styly", "Fighting Style"],
      ["epicke", "Epická požehnání", "Epic Boon"],
    ].map(([id, title, category]) => ({ id, title, entries: feats.filter(({ data }) => data.kategorie === category) })),
    vybaveni: equipment,
    kouzla: [
      { id: "sesilani", title: "Sesílání kouzel – související pravidla", links: glossary.filter(({ name }) => spellTerms.has(name)) },
      { id: "seznamy", title: "Seznamy podle povolání", children: classes.flatMap(({ name }) => {
        const list = spells.filter((spell) => spellClasses(spell).includes(name))
          .sort((a, b) => Number(a.data.uroven) - Number(b.data.uroven));
        return list.length ? [{ id: classSpellId(name), title: name, links: list }] : [];
      }) },
      { id: "popisy", title: "Popisy kouzel", entries: spells },
    ],
    tvorove: [{ id: "statbloky", title: "Statbloky ze SRD", entries: catalogue("monster") }],
    glosar: [
      { id: "stavy", title: "Stavy", entries: conditions },
      { id: "hesla", title: "Další hesla A–Z", entries: glossary.filter((entry) => !conditions.includes(entry)) },
    ],
  };
  return { sections, spells, feats, classes };
}

export function backgroundFeat(background: Entry, feats: Entry[]): Entry | undefined {
  const name = valueText(background.data.feat);
  return feats.find((feat) => feat.name === name)
    || feats.find((feat) => name.startsWith(feat.name + " ("));
}

function normalize(value: string) {
  return value.toLocaleLowerCase("cs").normalize("NFD").replace(/\p{M}/gu, "");
}

export function searchHandbook(pages: SearchPage[], query: string): SearchPage[] {
  const normalized = normalize(query).trim().replace(/\s+/g, " ");
  if (!normalized) return [];
  const terms = normalized.split(" ");
  return pages.map((page) => {
    const title = normalize(page.title);
    const text = title + " " + normalize(page.context + " " + page.text);
    return { page, rank: title === normalized ? 3 : terms.every((term) => title.includes(term)) ? 2 : terms.every((term) => text.includes(term)) ? 1 : 0 };
  }).filter(({ rank }) => rank > 0).sort((a, b) => b.rank - a.rank).map(({ page }) => page);
}
