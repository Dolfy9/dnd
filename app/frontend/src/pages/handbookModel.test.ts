import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-ignore vitest node env
import { readFileSync } from "node:fs";
import { RuleDetail } from "./PriruckaHrace";
import {
  CHAPTERS, backgroundFeat, buildHandbook, chapterHref, classSpellId, entryHref, searchHandbook, translated,
  type RuleData,
} from "./handbookModel";

function repoData<T>(path: string): T {
  return JSON.parse(readFileSync(new URL("../../../../web/assets/" + path, import.meta.url), "utf-8")) as T;
}

const rules = repoData<Record<string, Record<string, RuleData>>>("pravidla2024.json");
const spells = repoData<Record<string, RuleData>>("kouzla2024.json");
const glossary = repoData<(RuleData & { nazev: string })[]>("srd/glosar.json");
const monsters = repoData<(RuleData & { nazev: string })[]>("srd/bestiar.json");
const toRules = (data: Record<string, RuleData>) =>
  Object.entries(data).map(([key, data]) => ({ key, name: key, data }));

describe("Příručka hráče", () => {
  const book = buildHandbook({
    class: toRules(rules.tridy), subclass: toRules(rules.podtridy), feat: toRules(rules.featy),
    species: toRules(rules.druhy), background: toRules(rules.pozadi), spell: toRules(spells),
    glossary: glossary.map((data) => ({ key: data.nazev, name: data.nazev, data })),
    monster: monsters.map((data) => ({ key: data.nazev, name: data.nazev, data })),
  });

  it("používá pořadí jádra PHB včetně dodatků a odděluje starší a rozšiřující obsah", () => {
    expect(CHAPTERS.map(({ label }) => label)).toEqual(["1", "2", "3", "4", "5", "6", "7", "A", "B", "C"]);
    expect(book.classes).toHaveLength(12);
    expect(book.sections.povolani.flatMap((section) => section.children?.[0].entries || [])).toHaveLength(48);
    expect(book.sections["puvod-postavy"][0].entries).toHaveLength(16);
    expect(book.sections["puvod-postavy"][1].entries).toHaveLength(10);
    expect(book.sections["puvod-postavy"][1].entries?.map(({ name }) => name)).not.toContain("Half-Elf");
  });

  it("spojuje pozadí s talentem, povolání s kouzly a rozpozná i stavy bez štítku", () => {
    const guide = book.sections["puvod-postavy"][0].entries?.find(({ name }) => name === "Guide");
    const feat = backgroundFeat(guide!, book.feats);
    expect(entryHref(feat!)).toBe("/prirucka-hrace/odbornosti#feat-Magic%20Initiate");
    const wizard = book.sections.kouzla[1].children?.find(({ id }) => id === classSpellId("Wizard"));
    expect(wizard?.links?.some(({ name }) => name === "Fireball")).toBe(true);
    expect(book.sections.glosar[0].entries?.map(({ name }) => name)).toContain("Deafened");
  });

  it("zobrazuje Passive Perception ze statbloku tvora", () => {
    const bat = monsters.find(({ nazev }) => nazev === "Bat")!;
    const entry = { key: bat.nazev, name: bat.nazev, kind: "monster" as const, data: bat };
    const detail = renderToStaticMarkup(createElement(RuleDetail, { entry, book, dictionary: {} }));
    expect(detail).toContain("<dt>Passive Perception</dt><dd>11</dd>");
  });

  it("najde všech 17 tvorů dodatku v SRD včetně Venomous Snake", () => {
    const names = book.sections.tvorove[0].entries?.map(({ name }) => name);
    expect(names).toHaveLength(17);
    expect(names).toContain("Venomous Snake");
  });

  it("zobrazuje HP tvora s katalogovým vzorcem, je-li k dispozici", () => {
    const entry = book.sections.tvorove[0].entries!.find(({ name }) => name === "Venomous Snake")!;
    const detail = renderToStaticMarkup(createElement(RuleDetail, { entry, book, dictionary: {} }));
    expect(detail).toContain("<dt>HP</dt><dd>5 (2d4)</dd>");
    const withoutDice = { ...entry, data: { ...entry.data, hp_vzorec: "" } };
    expect(renderToStaticMarkup(createElement(RuleDetail, { entry: withoutDice, book, dictionary: {} })))
      .toContain("<dt>HP</dt><dd>5</dd>");
  });

  it("hledá bez diakritiky i v textu a řadí shodu názvu jako první", () => {
    const chapter = { href: chapterHref("hrani-hry"), title: "Hraní hry", context: "", text: "Zranění a léčení" };
    const heading = { href: chapterHref("hrani-hry", "damage-and-healing"), title: "Zranění a léčení", context: "", text: "" };
    expect(searchHandbook([chapter, heading], "zraneni leceni")).toEqual([heading, chapter]);
    const delayed = { href: "#delayed", title: "Delayed Blast Fireball", context: "", text: "" };
    const fireball = { ...delayed, href: "#fireball", title: "Fireball" };
    expect(searchHandbook([delayed, fireball], "Fireball")).toEqual([fireball, delayed]);
    expect(translated("Existing sentence.\nNo translation.", { "Existing sentence.": "Přeložená věta." }))
      .toBe("Přeložená věta.\nNo translation.");
  });
});
