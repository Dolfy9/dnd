import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BasicTokenCoin } from "../../boj/components/TokenCoin";
import { migrateMap } from "../../boj/model/mapV2";
import { MapPreview } from "../components/MapPreview";
import { mapCell, nextScene, placeBasicToken, rulerDistance, type BasicToken } from "./basicMap";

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

const token: BasicToken = { id: "t", name: "Stráž", color: "#356e8d", terrain: [3, 2] };
const original = { mrizka: ["....", ".##.", "...."] };

it("draws a portrait when selected and an initial for an older token", () => {
  const props = { ...token, x: 1, y: 1, step: 24 };
  const draw = (portrait?: string) => renderToStaticMarkup(createElement(BasicTokenCoin, { ...props, portrait }));
  expect(draw("/repo/elf.webp")).toContain('href="/repo/elf.webp"');
  expect(draw()).not.toContain("<image");
  expect(draw()).toContain(">S</text>");
  expect(draw()).toContain(">Stráž</text>");
});

it("projects onto a cropped terrain edge without losing the position after undo", () => {
  const cropped = { mrizka: [".."], posunMrizky: [-2, -1] as [number, number] };
  expect(placeBasicToken(token, cropped)).toEqual({ at: { x: 1, y: 0 }, clamped: true });
  expect(placeBasicToken(token, original)).toEqual({ at: { x: 3, y: 2 }, clamped: false });
  expect(token.terrain).toEqual([3, 2]);
});

it("keeps the shifted terrain square when the first background is added", () => {
  const shifted = { mrizka: ["....", "..##", "...."], posunMrizky: [1, 0] as [number, number] };
  const placed: BasicToken = { ...token, terrain: [1, 1] };
  const withImage = { ...shifted, obrazek: "mapa.jpg" };
  expect(placeBasicToken(placed, shifted)).toEqual({ at: { x: 2, y: 1 }, clamped: false });
  expect(placeBasicToken(placed, withImage)).toEqual(placeBasicToken(placed, shifted));
});

it("projects onto shifted terrain while MapPreview keeps the image fixed to its viewBox", () => {
  const map = migrateMap({ ...original, obrazek: "mapa.jpg", posunMrizky: [0, 0] });
  const shifted = { ...map, mrizka: ["....", "....", ".##."], posunMrizky: [0, 1] as [number, number] };
  const image = (m: typeof map) => renderToStaticMarkup(createElement(MapPreview, { map: m, staticLighting: true }))
    .match(/<image href="\/repo\/11_Mapy\/mapa\.jpg"[^>]*>/)?.[0];
  expect(image(map)).toBe('<image href="/repo/11_Mapy/mapa.jpg" width="96" height="72" preserveAspectRatio="none">');
  expect(image(shifted)).toBe(image(map));
  const placed: BasicToken = { ...token, terrain: [1, 1] };
  expect(placeBasicToken(placed, map)).toEqual({ at: { x: 1, y: 1 }, clamped: false });
  expect(placeBasicToken(placed, shifted)).toEqual({ at: { x: 1, y: 2 }, clamped: false });
  const expanded = { ...shifted, mrizka: [...shifted.mrizka, "...."] };
  expect(placeBasicToken(placed, expanded)).toEqual({ at: { x: 1, y: 2 }, clamped: false });
});
