import { describe, expect, it } from "vitest";
import { characterDraftKey, readCharacterDraft, writeCharacterDraft } from "./characterDraft";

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
});
