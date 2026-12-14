/* Render: iniciativa nesmí ukázat přesná HP nepřátel. */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { StavBoje, Token } from "../boj/types";
import { InitiativeScreen } from "./screens/InitiativeScreen";

const tok = (id: string, nazev: string, over: Partial<Token> = {}): Token => ({
  id, nazev, kind: "pc", side: "nepratele", s: 1,
  x: 0, y: 0, hp: 10, max: 10, tmp: 0, ac: 10, initB: 0, init: 15,
  speed: 30, swim: 0, fly: 0, climb: 0,
  saves: {}, mods: {}, atk: [], cond: [], effects: [], conc: false,
  react: false, spent: {}, slots: [], zdroje: [], ds: { ok: 0, fail: 0 },
  dead: false, odolnosti: [], imunity: [], zranitelnosti: [], imunity_stavu: [], smysly: [],
  xp: 0, ...over,
}) as Token;

const state = (): StavBoje => ({
  tok: [
    tok("h1", "Hrdina", { side: "druzina", hp: 17, max: 24 }),
    tok("e1", "Goblin Vůdce", { hp: 3, max: 21, hp_stav: "Těžce zraněný" }),
    tok("e2", "Kostlivec", { hp: 0, max: 13, dead: true }),
  ],
  ord: ["h1", "e1", "e2"], turn: 0, round: 2,
  log: [], eco: {}, zones: [], fx: [],
}) as StavBoje;

describe("<InitiativeScreen>", () => {
  it("ukazuje přesná HP družině a jen slovní stav nepřátelům", () => {
    const html = renderToStaticMarkup(<InitiativeScreen S={state()} battleName="Boj u Kaeru" />);
    // družina: přesná čísla
    expect(html).toContain("17");
    expect(html).toContain("/24");
    // nepřátelé: slovní stav, žádná čísla
    expect(html).toContain("Těžce zraněný");
    expect(html).not.toContain("3/21");
    expect(html).not.toContain("/21");
    expect(html).not.toContain("/13");
    // pořadí a jména
    expect(html.indexOf("Hrdina")).toBeLessThan(html.indexOf("Goblin Vůdce"));
    expect(html.indexOf("Goblin Vůdce")).toBeLessThan(html.indexOf("Kostlivec"));
    expect(html).toContain("Kolo 2");
    expect(html).toContain("Boj u Kaeru");
    expect(html).toContain("Další na řadě");
  });
  it("hp=false → žádný HP text ani oblouk", () => {
    // stav jak jej vrací server se zapnutým strip: žetony bez hp polí
    const stripped = state();
    stripped.tok = stripped.tok.map(t => {
      const { hp, max, tmp, hp_stav, ds, ...rest } = t;
      return rest as Token;
    });
    const html = renderToStaticMarkup(<InitiativeScreen S={stripped} battleName="Boj" hp={false} />);
    expect(html).not.toContain("obr-init-hp");
    expect(html).not.toContain("Těžce zraněný");
    expect(html).not.toContain("Nezraněný");
    expect(html).not.toContain("NaN");
    // jména, podmínky a pořadí zůstávají
    expect(html).toContain("Hrdina");
    expect(html).toContain("Goblin Vůdce");
  });
  it("prázdný stav → čekací obrazovka", () => {
    const html = renderToStaticMarkup(<InitiativeScreen S={null} />);
    expect(html).toContain("Čeká se na boj");
  });
});
