import type { CatalogValues } from "./catalogColumns";

const creatures: Record<string, string> = {
  beast: "Zvířata", humanoid: "Humanoidi", monstrosity: "Netvoři", dragon: "Draci",
  undead: "Nemrtví", fiend: "Démoni a ďáblové", celestial: "Nebešťané", fey: "Víly",
  giant: "Obři", elemental: "Elementálové", construct: "Konstrukty", aberration: "Aberace",
  plant: "Rostliny", ooze: "Slizy",
};

type Definition = { label: string; keys: string[]; format?: (raw: string) => string };
const itemKeys = ["kategorie", "druh", "typ"];
const variableMagic = /^(ioun stone|spell scroll|potions of healing|potion of giant strength)$/i;
const baseRarities = new Map([["potion of healing", "Common"]]);
const itemTypes: Record<string, string> = {
  weapon: "Magické zbraně", armor: "Magické zbroje", potion: "Lektvary", scroll: "Svitky",
  ring: "Prsteny", wand: "Hůlky, hole a žezla", staff: "Hůlky, hole a žezla", rod: "Hůlky, hole a žezla",
};
const itemFamilies: [RegExp, string][] = [
  [/\b(deck|balíček)\b/i, "Balíčky karet"],
  [/\bioun stones?\b/i, "Ioun Stones"],
  [/\bfigurines? of wondrous power\b/i, "Figurines of Wondrous Power"],
  [/\b(boots?|cloaks?|capes?|belts?|gloves?|gauntlets?|helms?|robes?|mantles?|amulets?|necklaces?|bracers?|goggles?|hats?|circlets?|headbands?|slippers?|brooch)\b/i, "Oděvy a doplňky"],
  [/\b(bags?|flasks?|bottles?|bowls?|decanters?|haversacks?|quivers?)\b/i, "Nádoby"],
  [/\b(instruments?|horns?|pipes?|chimes?|lutes?|lyres?|harps?|flutes?)\b/i, "Hudební nástroje"],
];
const fieldText = (value: unknown) => typeof value === "string" && value.trim() !== "—" ? value.trim() : "";

export function catalogItemRarity(row: CatalogValues, title: unknown): string {
  const name = typeof title === "string" ? title.trim() : "";
  return fieldText(row.vzacnost) || baseRarities.get(name.toLowerCase()) ||
    (variableMagic.test(name) ? "Různá vzácnost" : "");
}

const speciesType: Definition = {
  label: "Typ tvora", keys: ["typ"], format: raw => {
    const base = raw.split(/[;(]/, 1)[0].trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(creatures, base) ? base.slice(0, 1).toUpperCase() + base.slice(1) : raw;
  },
};
const definitions: Record<string, Definition> = {
  monster: { label: "Typ tvora", keys: ["typ"], format: raw => {
    const type = raw.toLowerCase();
    return Object.entries(creatures).find(([key]) => type === key || type.startsWith(key + " ("))?.[1]
      ?? (/^swarm\b.*\bbeasts?\b/.test(type) ? creatures.beast : raw);
  } },
  spell: { label: "Škola magie", keys: ["skola"] },
  item: { label: "Kategorie předmětu", keys: itemKeys },
  class: { label: "Typ zdroje", keys: ["kategorie"] },
  feat: { label: "Kategorie featu", keys: ["kategorie", "category"] },
  subclass: { label: "Povolání", keys: ["trida", "class"] },
  glossary: { label: "Typ hesla", keys: ["stitek"] },
  obchody: { label: "Typ obchodu", keys: ["typ"] },
  postavy: { label: "Druh postavy", keys: ["druh"] },
  druhy: speciesType,
  species: speciesType,
};

const categoryOrder: Record<string, string[]> = {
  monster: Object.values(creatures),
  class: ["Oficiální", "Partnerské", "Třetí strany", "Playtest"],
};

export function catalogSourceNotice(data: CatalogValues) {
  if (data.index_knihy === true) return data.kategorie === "Playtest" ? "Playtest (UA)" : "Plný text v knize";
}

export type CatalogCategory<T> = {
  label: string;
  fields: string[];
  value: (item: T) => string;
  order?: string[];
  item?: (row: T) => { magic: boolean; rarity: string; family: string };
};

export function catalogCategory<T>(kind: string, data: (row: T) => CatalogValues, name?: (row: T) => string): CatalogCategory<T> | undefined {
  const definition = Object.prototype.hasOwnProperty.call(definitions, kind) ? definitions[kind] : undefined;
  if (!definition) return;
  return {
    label: definition.label,
    fields: kind === "item" ? [...itemKeys, "vzacnost"] : definition.keys,
    order: categoryOrder[kind],
    item: kind === "item" ? item => {
      const row = data(item);
      const title = name?.(item).trim() || "";
      const rarity = catalogItemRarity(row, title);
      const type = itemKeys.map(key => fieldText(row[key]).toLowerCase())
        .find(key => Object.prototype.hasOwnProperty.call(itemTypes, key));
      const family = rarity.toLowerCase() === "artifact" ? "Artefakty" : type ? itemTypes[type]
        : itemFamilies.find(([pattern]) => pattern.test(title))?.[1] ?? "Ostatní zázračné";
      return { magic: !!rarity, rarity, family };
    } : undefined,
    value: item => {
      const row = data(item);
      const raw = definition.keys.map(key => fieldText(row[key])).find(Boolean);
      return raw ? definition.format?.(raw) ?? raw : "Ostatní";
    },
  };
}
