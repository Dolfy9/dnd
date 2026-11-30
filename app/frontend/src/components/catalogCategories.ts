import type { CatalogValues } from "./catalogColumns";

const creatures: Record<string, string> = {
  beast: "Zvířata", humanoid: "Humanoidi", monstrosity: "Netvoři", dragon: "Draci",
  undead: "Nemrtví", fiend: "Démoni a ďáblové", celestial: "Nebešťané", fey: "Víly",
  giant: "Obři", elemental: "Elementálové", construct: "Konstrukty", aberration: "Aberace",
  plant: "Rostliny", ooze: "Slizy",
};

type Definition = { label: string; keys: string[]; format?: (raw: string) => string };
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
  item: { label: "Kategorie předmětu", keys: ["kategorie", "druh", "typ"] },
  feat: { label: "Kategorie featu", keys: ["kategorie", "category"] },
  subclass: { label: "Povolání", keys: ["trida", "class"] },
  glossary: { label: "Typ hesla", keys: ["stitek"] },
  obchody: { label: "Typ obchodu", keys: ["typ"] },
  postavy: { label: "Druh postavy", keys: ["druh"] },
  druhy: speciesType,
  species: speciesType,
};

export type CatalogCategory<T> = {
  label: string;
  fields: string[];
  value: (item: T) => string;
  order?: string[];
};

export function catalogCategory<T>(kind: string, data: (row: T) => CatalogValues): CatalogCategory<T> | undefined {
  const definition = Object.prototype.hasOwnProperty.call(definitions, kind) ? definitions[kind] : undefined;
  if (!definition) return;
  return {
    label: definition.label,
    fields: definition.keys,
    order: kind === "monster" ? Object.values(creatures) : undefined,
    value: item => {
      const row = data(item);
      const raw = definition.keys.map(key => row[key]).find((value): value is string =>
        typeof value === "string" && value.trim() !== "" && value.trim() !== "—");
      return raw ? definition.format?.(raw.trim()) ?? raw.trim() : "Ostatní";
    },
  };
}
