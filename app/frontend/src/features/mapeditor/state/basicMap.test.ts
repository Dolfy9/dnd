import { expect, it } from "vitest";
import { mapCell, nextScene, rulerDistance } from "./basicMap";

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
