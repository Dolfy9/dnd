import { describe, expect, it } from "vitest";
import type { StavBoje, Token } from "../boj/types";
import { activeToken, effectiveMode, imageSrc, initiativeList, publicHp, scrollOffset, transitionKey, upcoming } from "./model";
import { EMPTY_CONTENT } from "./types";

const tok = (id: string, over: Partial<Token> = {}): Token => ({
  id, nazev: id, kind: "pc", side: "nepratele", s: 1,
  x: 0, y: 0, hp: 10, max: 10, tmp: 0, ac: 10, initB: 0, init: null,
  speed: 30, swim: 0, fly: 0, climb: 0,
  saves: {}, mods: {}, atk: [], cond: [], effects: [], conc: false,
  react: false, spent: {}, slots: [], zdroje: [], ds: { ok: 0, fail: 0 },
  dead: false, odolnosti: [], imunity: [], zranitelnosti: [], imunity_stavu: [], smysly: [],
  xp: 0, ...over,
}) as Token;

const S = (over: Partial<StavBoje> = {}): StavBoje => ({
  tok: [], ord: [], turn: -1, round: 1, log: [], eco: {}, zones: [], fx: [], ...over,
}) as StavBoje;

describe("initiativeList / activeToken / upcoming", () => {
  const a = tok("a", { side: "druzina" }), b = tok("b"), c = tok("c");
  const st = S({ tok: [b, a, c], ord: ["a", "b", "c"], turn: 1, round: 3 });

  it("řadí žetony podle ord, ne podle tok", () => {
    expect(initiativeList(st).map(t => t.id)).toEqual(["a", "b", "c"]);
  });
  it("aktivní je ord[turn]", () => {
    expect(activeToken(st)?.id).toBe("b");
  });
  it("upcoming cyklí přes konec", () => {
    expect(upcoming(st, 2).map(t => t.id)).toEqual(["c", "a"]);
  });
  it("upcoming přeskakuje mrtvé žetony", () => {
    const st2 = S({ tok: [a, tok("b", { dead: true }), c], ord: ["a", "b", "c"], turn: 1 });
    // aktivní 'b' je mrtvý — upcoming ho nesmí vrátit; další živý je 'c' pak 'a'
    expect(upcoming(st2, 2).map(t => t.id)).toEqual(["c", "a"]);
    const st3 = S({ tok: [a, b, tok("c", { dead: true })], ord: ["a", "b", "c"], turn: 0 });
    // aktivní 'a' se nikdy nevrátí — jediný další živý je 'b'
    expect(upcoming(st3, 2).map(t => t.id)).toEqual(["b"]);
    // všichni ostatní mrtví → prázdné
    const st4 = S({ tok: [a, tok("b", { dead: true }), tok("c", { dead: true })], ord: ["a", "b", "c"], turn: 0 });
    expect(upcoming(st4, 2)).toEqual([]);
  });
  it("žetony mimo ord se přidají na konec", () => {
    expect(initiativeList(S({ tok: [a, b], ord: ["a"], turn: 0 })).map(t => t.id)).toEqual(["a", "b"]);
  });
});

describe("publicHp – tajnost čísel", () => {
  it("družina ukazuje přesná čísla", () => {
    const hp = publicHp(tok("h", { side: "druzina", hp: 7, max: 20 }));
    expect(hp).toEqual({ kind: "exact", hp: 7, max: 20, frac: 7 / 20 });
  });
  it("nepřátelé dostanou jen slovní stav", () => {
    const hp = publicHp(tok("g", { hp: 3, max: 7, hp_stav: "Těžce zraněný" }));
    expect(hp.kind).toBe("bucket");
    expect((hp as { label: string }).label).toBe("Těžce zraněný");
    expect(JSON.stringify(hp)).not.toContain('"hp"');
  });
  it("mrtvý → bucket Mrtvý", () => {
    const hp = publicHp(tok("d", { hp: 0, max: 9, dead: true }));
    expect(hp.kind).toBe("bucket");
    expect((hp as { label: string }).label).toBe("Mrtvý");
  });
});

describe("scrollOffset", () => {
  it("0 → 0, 1 → plný rozsah, clampuje", () => {
    expect(scrollOffset(0, 1000, 400)).toBe(0);
    expect(scrollOffset(1, 1000, 400)).toBe(600);
    expect(scrollOffset(0.5, 1000, 400)).toBe(300);
    expect(scrollOffset(2, 1000, 400)).toBe(600);
    expect(scrollOffset(-1, 1000, 400)).toBe(0);
  });
  it("kratší obsah → 0", () => {
    expect(scrollOffset(1, 300, 400)).toBe(0);
  });
});

describe("effectiveMode + transitionKey", () => {
  const base = { ...EMPTY_CONTENT };
  it("stranka bez resolved.html → prazdna (tajná/odstraněná)", () => {
    expect(effectiveMode({ ...base, mode: "stranka" }, {})).toBe("prazdna");
    expect(effectiveMode({ ...base, mode: "stranka" }, { html: "<p>x</p>" })).toBe("stranka");
  });
  it("boj bez resolved.battle_id → prazdna", () => {
    expect(effectiveMode({ ...base, mode: "boj", battle_id: "b1" }, {})).toBe("prazdna");
    expect(effectiveMode({ ...base, mode: "boj", battle_id: "b1" }, { battle_id: "b1" })).toBe("boj");
  });
  it("obrazek bez src → prazdna", () => {
    expect(effectiveMode({ ...base, mode: "obrazek" }, {})).toBe("prazdna");
  });
  it("transitionKey mění scénu, ne každou úpravu scrollu", () => {
    const c = { ...base, mode: "stranka" as const, page_path: "a.md" };
    expect(transitionKey(c)).toBe(transitionKey({ ...c, scroll: 0.7 }));
    expect(transitionKey(c)).not.toBe(transitionKey({ ...c, page_path: "b.md" }));
  });
});

describe("imageSrc", () => {
  it("preferuje resolved src", () => {
    expect(imageSrc("x.png", "/repo/y.png")).toBe("/repo/y.png");
  });
  it("repo cesta a http URL projdou, ostatní → /repo/", () => {
    expect(imageSrc("/repo/a/b.png")).toBe("/repo/a/b.png");
    expect(imageSrc("https://e.cz/i.png")).toBe("https://e.cz/i.png");
    expect(imageSrc("a/b.png")).toBe("/repo/a/b.png");
    expect(imageSrc("")).toBe("");
  });
});
