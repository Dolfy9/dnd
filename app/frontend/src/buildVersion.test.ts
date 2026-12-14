import { expect, it } from "vitest";
import { buildStatus, displayShouldReload, ownBuild } from "./buildVersion";

const fakeStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

it("buildStatus: unknown until both ids known, then same/different", () => {
  expect(buildStatus(null, "a1b2")).toBe("unknown");
  expect(buildStatus("a1b2", null)).toBe("unknown");
  expect(buildStatus("a1b2", "a1b2")).toBe("same");
  expect(buildStatus("a1b2", "c3d4")).toBe("different");
});

it("displayShouldReload: jednou za build id, bez smyčky", () => {
  const store = fakeStore();
  expect(displayShouldReload("b1", store)).toBe(true);   // první reload → zapíše id
  expect(displayShouldReload("b1", store)).toBe(false);  // stejný build → už ne (loop guard)
  expect(displayShouldReload("b2", store)).toBe(true);   // novější build → zase jednou
  expect(displayShouldReload("b2", store)).toBe(false);
  expect(displayShouldReload(null, store)).toBe(false);  // neznámý build → nereoloadovat
});

it("ownBuild: název hlavního skriptu, jinak null (vite dev)", () => {
  const doc = (src: string | null) => ({ querySelector: () => (src === null ? null : { getAttribute: () => src }) }) as unknown as Pick<Document, "querySelector">;
  expect(ownBuild(doc("/assets/index-CMgG8qXM.js"))).toBe("index-CMgG8qXM.js");
  expect(ownBuild(doc("/src/main.tsx"))).toBeNull();
  expect(ownBuild(doc(null))).toBeNull();
});
