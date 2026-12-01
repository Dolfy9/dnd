import { describe, expect, it } from "vitest";
import { characterDraftKey, clearCharacterDraft, readCharacterDraft, restoreCharacterDraft, writeCharacterDraft } from "./characterDraft";

describe("koncept postavy", () => {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
  const seed = new URLSearchParams("trida=Wizard");
  it("obnoví údaje, krok i hody pod stejným účtem a předvyplněním", () => {
    const draft = { data: { jmeno: "Ira", tridy: ["Wizard"] }, step: 4, roll: [[6, 5, 4, 1]] };
    const key = characterDraftKey(8, seed);
    writeCharacterDraft(storage, key, draft);
    expect(readCharacterDraft(storage, key, {}, 10)).toEqual(draft);
    expect(readCharacterDraft(storage, characterDraftKey(9, seed), {}, 10)).toBeNull();
    expect(readCharacterDraft(storage, characterDraftKey(8, new URLSearchParams()), {}, 10)).toBeNull();
  });
  it("odmítne starý formát a omezí neplatný krok", () => {
    storage.setItem("bad", '{"version":0,"data":{}}');
    expect(readCharacterDraft(storage, "bad", {}, 10)).toBeNull();
    writeCharacterDraft(storage, "bad", { data: { jmeno: "Ira" }, step: 10, roll: null });
    expect(readCharacterDraft(storage, "bad", {}, 10)?.step).toBe(0);
  });
  it("oddělí koncepty v kartách a po dokončení neobnoví starý koncept", () => {
    const tabStorage = () => {
      const entries = new Map<string, string>();
      return { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); } };
    };
    const a = tabStorage(), b = tabStorage(), old = tabStorage();
    const key = characterDraftKey(8, seed);
    for (const [target, jmeno] of [[old, "Starý"], [a, "První"], [b, "Druhý"]] as const) {
      writeCharacterDraft(target, key, { data: { jmeno }, step: 1, roll: null });
    }
    const restore = (target: typeof a) => restoreCharacterDraft(target, old, key, { jmeno: "" }, 10)?.data.jmeno;
    expect(restore(a)).toBe("První");
    clearCharacterDraft(a, key);
    expect(restore(a)).toBeUndefined();
    expect(restore(b)).toBe("Druhý");
  });
  it("nevrátí předvyplněné pozadí po jeho vymazání", () => {
    const initial = { pozadi: "Sage" };
    writeCharacterDraft(storage, "cleared", { data: { pozadi: "" }, step: 3, roll: null });
    expect(readCharacterDraft(storage, "cleared", initial, 10)?.data.pozadi).toBe("");
    writeCharacterDraft(storage, "cleared", { data: {}, step: 3, roll: null });
    expect(readCharacterDraft(storage, "cleared", initial, 10)?.data.pozadi).toBe("");
  });
});
