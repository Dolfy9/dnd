import { expect, it } from "vitest";
import { mapCell, nextScene, placeBasicToken, rulerDistance } from "./basicMap";

it("uses the battle ruler’s five-foot grid, including diagonals", () => {
  expect(rulerDistance({ x: 4, y: 2 }, { x: 1, y: 4 })).toEqual({ squares: 3, feet: 15 });
  expect(rulerDistance({ x: 4, y: 2 }, { x: 4, y: 2 })).toEqual({ squares: 0, feet: 0 });
});

it("snaps to cells and clips drags at the edge of the current row", () => {
  const grid = ["....", ".."];
  expect(mapCell(74, 8, 24, grid)).toEqual({ x: 3, y: 0 });
  expect(mapCell(120, 120, 24, grid)).toEqual({ x: 1, y: 1 });
  expect(mapCell(-5, -5, 24, grid)).toEqual({ x: 0, y: 0 });
});

it("does not replace a newer shared scene with a stale response", () => {
  const older = { tokens: [], version: 1 };
  const newer = { tokens: [], version: 2 };
  expect(nextScene(newer, older)).toBe(newer);
  expect(nextScene(older, newer)).toBe(newer);
});

const token = { id: "t", name: "Stráž", color: "#356e8d", terrain: [3, 2], image: [.875, 2.5 / 3] } as const;
const anchored = { ...token, terrain: [...token.terrain], image: [...token.image] } satisfies Parameters<typeof placeBasicToken>[0];
const original = { mrizka: ["....", ".##.", "...."] };

it("projects onto a cropped terrain edge without losing the position after undo", () => {
  const cropped = { mrizka: [".."], posunMrizky: [-2, -1] as [number, number] };
  expect(placeBasicToken(anchored, cropped)).toEqual({ at: { x: 1, y: 0 }, clamped: true });
  expect(placeBasicToken(anchored, original)).toEqual({ at: { x: 3, y: 2 }, clamped: false });
  expect(anchored).toEqual(token);
});

it("keeps the token on the same image point when the terrain origin shifts", () => {
  const map = { ...original, obrazek: "mapa.jpg", posunMrizky: [1, -1] as [number, number] };
  expect(placeBasicToken(anchored, map)).toEqual({ at: { x: 3, y: 2 }, clamped: false });
  const stretched = placeBasicToken(anchored, { ...map, mrizka: Array(6).fill("........") });
  expect(stretched).toEqual({ at: { x: 6.5, y: 4.5 }, clamped: false });
});
