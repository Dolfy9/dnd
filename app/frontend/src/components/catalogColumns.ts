import { Dice6, Gem, Heart, Shield, Sparkles, Swords, WandSparkles } from "lucide-react";
import type { CatalogColumn } from "./CatalogView";
import { catalogItemRarity } from "./catalogCategories";

export type CatalogValues = Record<string, unknown>;
export const itemPriceText = (row: CatalogValues) => {
  if (row.cena_bezcenny) return "Nevyčíslitelná";
  if (row.cena == null || row.cena === "") return "—";
  const value = String(row.cena);
  return /^\d+(?:\.\d+)?$/.test(value) ? `${value} GP` : value;
};
export const itemPriceNote = (row: CatalogValues) => row.cena_odhad === "rarity" ? "odhad dle vzácnosti"
  : row.cena_odhad === "scribe" ? "podle nákladů na přepis" : undefined;
type Column = Omit<CatalogColumn<CatalogValues>, "value"> & {
  value: (row: CatalogValues, title: unknown) => unknown;
};
const field = (key: string, label: string, badge = false, sort?: Column["sort"]): Column =>
  ({ label, badge, sort, value: row => row[key] });
const num = (key: string, label: string, badge = false) => field(key, label, badge, "number");
const flag = (key: string, label: string, value: (row: CatalogValues) => unknown = row => row[key]): Column =>
  ({ label, value: row => {
    const v = value(row);
    if (v == null || v === "") return undefined;
    return /^(false|0|no|ne)$/i.test(String(v)) ? "Ne" : "Ano";
  } });
const fallback = (label: string, keys: string[], badge = false, sort?: Column["sort"]): Column =>
  ({ label, badge, sort, value: row => keys.map(key => row[key]).find(value => value != null && value !== "") });
const match = (key: string, pattern: RegExp) => (row: CatalogValues) =>
  row[key] == null || row[key] === "" ? undefined : pattern.test(String(row[key]));
const prop = (value: unknown, key: string) => (value as CatalogValues | undefined)?.[key];
const names = (value: unknown, key = "nazev") => Array.isArray(value)
  ? value.map(v => typeof v === "object" ? prop(v, key) : v).filter(Boolean)
  : value && typeof value === "object" ? Object.keys(value) : value;
const speed = (value: unknown) => value && typeof value === "object"
  ? Object.entries(value).map(([mode, distance]) => `${distance} ft. (${mode})`).join(", ")
  : typeof value === "number" ? `${value} ft.` : value;
const speedColumn: Column = { label: "Rychlost", sort: "number", badge: true, value: r => speed(r.rychlost),
  sortValue: r => prop(r.rychlost, "walk") ?? (r.rychlost && typeof r.rychlost === "object" ? Math.max(...Object.values(r.rychlost).map(Number)) : r.rychlost) };
const source = field("zdroj", "Zdroj");
const year = num("rok", "Rok");
const edition = field("edice", "Edice");
const publisher = field("vydavatel", "Vydavatel");
const thirdParty = flag("treti_strana", "Třetí strana");
const verified = field("overeno", "Ověřeno");
const legacy = flag("legacy", "Legacy");
const alternative = field("alternativa_2024", "Alternativa 2024");
const type = field("typ", "Typ");
const size = field("velikost", "Velikost", true);
const centuryCounts: Record<string, number> = { jedno: 1, dvě: 2, tři: 3, čtyři: 4 };
function lifespanYears(value: unknown): number | undefined {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  if (/^\s*\d+\s*$/.test(value)) return Number(value);
  for (const part of value.split(/[;\n]|[.!?]\s+/)) {
    const clause = part.trim();
    if (/(?:pravidlo|playtest)\s+uvádí/i.test(clause)) continue;
    const statement = clause.match(/(?:^|\s)(?:žije|žijí|žít|dožívá(?:jí)?|dožít|životnost|délka života)\s+(.+)/i)?.[1]
      ?? clause.match(/^(?:(?:asi|přes|do|přibližně|průměrně|až|zhruba)\s+)*((?:\d|sto\s|století|jedno\s).*)/i)?.[1];
    if (!statement) continue;
    const duration = statement.split(/(?:,\s*|\s+a\s+)(?=dospív|dospěl|stárn)/i)[0];
    const years = duration.match(/(\d+|\bsto)\s+(?:let|rok(?:y|ů)?|years?)(?![\p{L}\p{N}])/iu)?.[1];
    if (years) return /^sto$/i.test(years) ? 100 : Number(years);
    const centuries = duration.match(/(?:^|\s)(\d+|jedno|dvě|tři|čtyři)\s+století(?![\p{L}\p{N}])/iu)?.[1]?.toLowerCase();
    if (centuries) return 100 * (centuryCounts[centuries] ?? Number(centuries));
    if (/(?:^|\s(?:než|asi|zhruba|přibližně|kolem|až)\s+)století(?![\p{L}\p{N}])/iu.test(duration)) return 100;
  }
}
const lifespan: Column = { ...num("delka_zivota", "Délka života"), sortValue: r => lifespanYears(r.delka_zivota) };
const tags = field("tags", "Štítky");
const status = field("status", "Stav");
const abilities = ["STR", "DEX", "CON", "INT", "WIS", "CHA"].map(label =>
  ({ label, sort: "number" as const, value: (r: CatalogValues) => prop(r.atributy, label) }));
const traits = (key: string, label: string): Column => ({ label, value: r => names(r[key]) });
const core = (key: string, label: string, badge = false): Column => ({ label, badge, value: r => prop(r.core, key) });
const shortAbilities = (text: string) => text
  .replace(/\b(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/gi, ability => ability.slice(0, 3).toUpperCase())
  .replace(/\s+or\s+/gi, "/").replace(/,?\s+and\s+/gi, ", ");
const indexText = (format: (text: string) => string = text => text) =>
  (text: string, row: CatalogValues) => row.index_knihy === true ? format(text) : undefined;
const entityName = (key: string, label: string, badge = false): Column =>
  ({ label, badge, value: r => prop(r[key], "title") });
const entityNames = (key: string, label: string, badge = false): Column =>
  ({ label, badge, value: r => names(r[key], "name") });
const facet = (key: string, label: string): Column => ({ label, value: r => names(prop(r.vazby, key), "title") });

const fields: Record<string, Column[]> = {
  postavy: [
    field("titul", "Titul", true), field("druh", "Druh", true), field("tridy", "Povolání", true),
    num("uroven", "Úroveň", true), num("zmínky", "Vazby"), field("pozadi", "Pozadí"), field("zarovnani", "Přesvědčení"),
    field("pohlavi", "Pohlaví"), num("vek", "Věk"), size, field("jazyky", "Jazyky"), field("dovednosti", "Dovednosti"),
    field("expertiza", "Expertise"), field("nastroje", "Nástroje"), field("featy", "Featy"),
    num("xp", "XP"), num("hp_rucne", "Ruční HP"), num("ac_rucne", "Ruční AC"), num("rychlost_rucne", "Ruční rychlost"),
    ...abilities, field("smysly", "Smysly"), field("zachrany_navic", "Záchranné hody navíc"),
    field("odolnosti", "Odolnosti"), field("imunity", "Imunity"), field("zranitelnosti", "Zranitelnosti"),
    { label: "Zbroj", value: r => prop(r.zbroj, "nazev") ?? (typeof r.zbroj === "string" ? r.zbroj : undefined) },
    traits("zbrane", "Zbraně"), traits("utoky", "Útoky"), field("mastery", "Weapon Mastery"),
    field("vybava", "Vybavení"), field("penize", "Peníze"), field("naladeni", "Attunement"), traits("kouzla", "Kouzla"),
    facet("zeme", "Země"), facet("mesta", "Města"), facet("frakce", "Frakce"),
    facet("kampane", "Kampaně"), tags, status,
  ],
  obchody: [
    field("typ", "Typ", true), entityName("mesto", "Město", true), entityNames("majitel", "Majitel", true),
    field("ctvrt", "Čtvrť"), entityName("zeme", "Země"), entityNames("personal", "Personál"),
    field("oteviraci_doba", "Otevírací doba"), traits("nabidka", "Nabídka"), traits("sluzby", "Služby"), tags, status,
  ],
  druhy: [size, speedColumn, { ...source, badge: true }, type, lifespan, edition, year, publisher, legacy, alternative, thirdParty, verified, tags, status],
  frakce: [{ ...tags, badge: true }, { ...status, badge: true }],
  mesta: [{ ...tags, badge: true }, { ...status, badge: true }],
  zeme: [{ ...tags, badge: true }, { ...status, badge: true }],
  class: [
    { ...fallback("Hit Die", ["hit_die", "hit-die", "kostka"], true, "number"), cardIcon: Dice6, cardMark: "die" },
    { ...core("Primary Ability", "Hlavní atribut", true), cardText: text => `Atribut: ${shortAbilities(text)}` },
    { ...core("Saving Throw Proficiencies", "Záchranné hody", true), cardText: text => `Hody: ${shortAbilities(text)}` },
    core("Skill Proficiencies", "Dovednosti"),
    core("Weapon Proficiencies", "Zbraně"), core("Tool Proficiencies", "Nástroje"), core("Armor Training", "Zbroje"),
    core("Starting Equipment", "Počáteční vybavení"), traits("rysy", "Schopnosti"), source, year, publisher, thirdParty, verified,
  ],
  subclass: [
    fallback("Povolání", ["trida", "class"], true), traits("rysy", "Schopnosti"), source, year, publisher,
    field("revize", "Revize"), field("oznameno", "Oznámeno"), field("poznamka", "Poznámka"), legacy, alternative, thirdParty, verified,
  ],
  background: [
    fallback("Feat", ["feat", "origin_feat"], true), field("atributy", "Atributy", true), field("dovednosti", "Dovednosti"),
    field("nastroj", "Nástroje"), field("vybava", "Vybavení"), source,
  ],
  feat: [fallback("Kategorie", ["kategorie", "category"], true), field("predpoklad", "Předpoklady", true), source],
  spell: [
    { ...field("uroven", "Úroveň", true, "level"), cardIcon: Sparkles, cardMark: "rune" },
    { ...field("skola", "Škola", true), cardIcon: WandSparkles }, field("cas", "Sesílání"),
    field("dosah", "Dosah", false, "distance"), field("slozky", "Složky"), field("trvani", "Trvání"),
    flag("koncentrace", "Concentration", r => r.koncentrace ?? match("trvani", /\bconcentration\b/i)(r)),
    flag("ritual", "Ritual", r => r.ritual ?? match("cas", /\britual\b/i)(r)),
    field("tridy", "Povolání"), field("vyssi_urovne", "Vyšší úrovně"), source,
  ],
  monster: [
    { ...num("cr", "CR", true), cardIcon: Swords, cardMark: "medal" },
    { ...num("hp", "HP", true), cardIcon: Heart, cardMark: "heart" }, { ...num("ac", "AC", true), cardIcon: Shield, cardMark: "shield" },
    { ...type, badge: true, cardText: indexText() }, { ...size, cardText: indexText() },
    field("zarovnani", "Přesvědčení"), speedColumn, num("xp", "XP"), num("iniciativa", "Initiative"),
    field("hp_vzorec", "Hit Dice"), field("ac_detail", "Detail AC"), ...abilities,
    field("zachrany", "Záchranné hody"), field("dovednosti", "Dovednosti"), field("jazyky", "Jazyky"),
    field("imunity", "Imunity"), field("odolnosti", "Odolnosti"), field("zranitelnosti", "Zranitelnosti"),
    { label: "Smysly", value: r => speed(r.smysly) }, num("pasivni_vnimani", "Passive Perception"),
    traits("rysy", "Schopnosti"), traits("akce", "Akce"), traits("bonusove_akce", "Bonusové akce"),
    traits("reakce", "Reakce"), traits("legendarni", "Legendární akce"), source,
  ],
  item: [
    field("druh", "Typ", true), { ...field("kategorie", "Kategorie", true), cardText: indexText() },
    { label: "Vzácnost", value: catalogItemRarity, badge: true, cardIcon: Gem, cardMark: "gem" },
    { label: "Cena", value: itemPriceText, sort: "cost", sortValue: row => row.cena, badge: true, cardText: text => text,
      tooltip: itemPriceNote }, fallback("Váha (lb.)", ["vaha", "hmotnost"], false, "number"),
    { ...flag("attunement", "Attunement", r => r.attunement ?? r.naladeni), badge: true,
      cardText: indexText(text => `Naladění: ${text.toLowerCase()}`) }, source,
  ],
  species: [size, speedColumn, type, lifespan, traits("rysy", "Schopnosti"), source, edition, year, publisher, legacy, alternative, thirdParty, verified],
  glossary: [field("stitek", "Štítek", true), source],
};

export function catalogColumns<T>(kind: string, nameLabel: string, title: (r: T) => unknown,
                                  data: (r: T) => CatalogValues): CatalogColumn<T>[] {
  return [{ label: nameLabel, value: title }, ...(fields[kind] || []).map(({ value, sortValue, cardText, tooltip, ...column }) => ({
    ...column, value: (row: T) => value(data(row), title(row)), sortValue: sortValue && ((row: T) => sortValue(data(row))),
    cardText: cardText && ((text: string, row: T) => cardText(text, data(row))),
    tooltip: tooltip && ((row: T) => tooltip(data(row))),
  }))];
}
