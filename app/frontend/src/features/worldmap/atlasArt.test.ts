import { describe, expect, it, vi } from "vitest";
import { filterAssets } from "./AssetsPanel";
import { atlasId } from "./editorId";
import { placeArtId } from "./places";
import { addStep, emptyDraft, newHistory, restoreDraft, serializeDraft, undo } from "./draft";
import type { ArtLayer } from "./audit";
import type { Border, Point } from "./audit";
import { validateLines } from "./topology";
// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";

const assets = new URL("../../../../../web/assets/", import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, assets), "utf8");
vi.mock("leaflet", () => ({ default: {} }));

describe("painted atlas artwork", () => {
  it("creates a UUID on HTTP origins without randomUUID", () => {
    const source = { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) } as Crypto;
    expect(atlasId(source)).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  it("keeps the art separable from parchment and fills towns without matching artwork", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    const scripts = ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n");
    new Function("window", "Image", scripts)(renderer, class {});
    const svg = { innerHTML: "", setAttribute() {} } as {
      innerHTML: string;
      setAttribute: () => void;
      _svSpriteState?: { sprites: { n: string; x: number; w: number; minScreen: number }[] };
    };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    render(svg, { sirka: 400, vyska: 300, rozptyl: false, symboly: [
      { typ: "zricenina", x: 100, y: 110 }, { typ: "kop_aram", x: 200, y: 210 },
    ] }, { separatePlaceLayer: true, illustratePlaces: true, mista: [
      { typ: "mesto", nazev: "Město", x: 100, y: 110 }, { typ: "mesto", nazev: "Kop Aram", x: 200, y: 210 },
    ] }, "/");
    expect(svg.innerHTML).toContain("<g data-atlas-base>");
    expect(svg.innerHTML).toContain('<g data-atlas-art><foreignObject id="sv-spr"');
    expect(svg._svSpriteState?.sprites).toEqual([
      expect.objectContaining({ n: "mesto", x: 100, minScreen: 24 }),
      expect.objectContaining({ n: "zricenina", x: 100 }),
      expect.objectContaining({ n: "silueta_kop_aram", x: 200, symbol: 1 }),
    ]);
    const catalog = (renderer.MontelienSvet as { assetCatalog: (root: string) => Parameters<typeof filterAssets>[0] }).assetCatalog("/");
    expect(filterAssets(catalog, "Dekorace", "zricenina")).toContainEqual(expect.objectContaining({
      id: "zricenina", image: "/assets/svet/zricenina.webp",
    }));
    const unit = svg._svSpriteState!.sprites.find(s => s.n === "silueta_kop_aram")!;
    render(svg, { sirka: 400, vyska: 300, rozptyl: false, symboly: [{ typ: "kop_aram", x: 200, y: 210, m: 5 }] },
      { separatePlaceLayer: true, illustratePlaces: true, mista: [{ typ: "mesto", nazev: "Kop Aram", x: 200, y: 210 }] }, "/");
    expect(svg._svSpriteState!.sprites[0]).toMatchObject({ w: unit.w * 5, minScreen: unit.minScreen * 5 });
  });

  it("paints procedural forests and authored terrain stamps over the satellite basemap", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    const frames: (() => void)[] = [];
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))
      (renderer, class {}, (frame: () => void) => frames.push(frame));
    const drawn: { name: string; opacity: number }[] = [];
    const context = new Proxy({
      globalAlpha: 1,
      drawImage(image: { name: string }) { drawn.push({ name: image.name, opacity: this.globalAlpha }); },
    }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
    const canvas = { getContext: () => context };
    const svg = { setAttribute() {}, querySelectorAll: () => [{ setAttribute() {}, querySelector: () => canvas }],
      _svSpriteState: undefined as { images: Record<string, object>; schedule: () => void;
        sprites: { n: string; symbol?: number; generated?: string }[] } | undefined };
    const { render } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
    };
    const body = [[0, 0], [190, 0], [190, 190], [0, 190]];
    render(svg, { sirka: 200, vyska: 200, pevnina: [{ typ: "pevnina", body }], oblasti: [{ typ: "les", body }],
      symboly: [{ typ: "hora", x: 25, y: 25 }, { typ: "hrad", x: 50, y: 50 }] },
      { separatePlaceLayer: true, illustratePlaces: true }, "/");
    const state = svg._svSpriteState!;
    state.images = Object.fromEntries(state.sprites.flatMap(s => [s.n, s.n + "#tmavy"].map(key => [key, { name: s.n }])));
    state.schedule();
    frames.shift()!();
    const forest = state.sprites.find(s => s.generated)!;
    const mountain = state.sprites.find(s => s.symbol === 0)!;
    const castle = state.sprites.find(s => s.symbol === 1)!;
    expect(drawn).toEqual(expect.arrayContaining([forest, mountain, castle].map(s => ({ name: s.n, opacity: 1 }))));
  });

  it("reuses the painted viewport on small pans and redraws when the viewport leaves it", () => {
    let x = 40;
    const frames: (() => void)[] = [];
    const canvas = { getContext: () => ({ setTransform() {} }) };
    const setAttribute = vi.fn();
    const svg = { setAttribute() {}, querySelectorAll: () => [{ setAttribute, querySelector: () => canvas }],
      _svSpriteState: undefined as { schedule: () => void } | undefined };
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")),
      MontelienMapa: { on() {}, getBounds: () => ({ getWest: () => x, getEast: () => x + 80,
        getNorth: () => 160, getSouth: () => 80 }) } } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))
      (renderer, class {}, (f: () => void) => frames.push(f));
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    render(svg, { sirka: 200, vyska: 200 }, {}, "/");
    const draw = () => { svg._svSpriteState!.schedule(); frames.shift()!(); };
    draw();
    expect(setAttribute).toHaveBeenCalledTimes(4);
    x += 10;
    draw();
    expect(setAttribute).toHaveBeenCalledTimes(4);
    x += 30;
    draw();
    expect(setAttribute).toHaveBeenCalledTimes(8);
  });

  it("clips rivers to a union of land rings even when a brush ring winds the other way", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { innerHTML: "", setAttribute() {} };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    render(svg, { sirka: 100, vyska: 100, rozptyl: false, pevnina: [
      { typ: "pevnina", body: [[0, 0], [80, 0], [80, 80], [0, 80]] },
      { typ: "pevnina", stetec: true, body: [[20, 20], [20, 40], [40, 40], [40, 20]] },
    ], reky: [{ body: [[5, 30], [75, 30]] }] }, {}, "/");
    const clip = svg.innerHTML.match(/<clipPath id="sv-souse">(.+?)<\/clipPath>/)?.[1];
    expect(clip?.match(/<path /g)).toHaveLength(2);
    expect(svg.innerHTML).toMatch(/clip-path="url\(#sv-souse\)"[^>]*><path d="M5,30/);
  });

  it("uses the most recent coast stroke at each terrain illustration, including across grid cells", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    type Sprite = { x: number; y: number };
    const svg = { innerHTML: "", setAttribute() {} } as { _svSpriteState?: { sprites: Sprite[] } };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    const body = [[48, 48], [188, 48], [188, 188], [48, 188]];
    const base = { sirka: 256, vyska: 256, rozptyl: false, oblasti: [{ typ: "les", body }] };
    const land = { typ: "pevnina", body };
    const wet = { typ: "jezero", stetec: true, body };
    const dry = { ...land, stetec: true };
    const sprites = (pevnina: object[]) => {
      render(svg, { ...base, pevnina }, {}, "/");
      return svg._svSpriteState!.sprites.map(({ x, y }) => [x, y]);
    };
    const forest = sprites([land]);
    expect(forest.some(([x]) => x < 64)).toBe(true);
    expect(forest.some(([x]) => x > 128)).toBe(true);
    expect(sprites([land, wet, dry])).toEqual(forest);
    expect(sprites([land, dry, wet])).toEqual([]);
  });

  it("renders editable line width and dashed style", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { innerHTML: "", setAttribute() {} };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    render(svg, { sirka: 100, vyska: 100, rozptyl: false, reky: [{ body: [[5, 20], [75, 20]], sirka: 4, carkovana: true }],
      cesty: [{ body: [[5, 40], [75, 40]], typ: "stezka", sirka: 6, carkovana: true }],
      hranice: [{ body: [[5, 60], [75, 60]], typ: "statni", sirka: 7, carkovana: false },
        { body: [[5, 70], [75, 70]], typ: "statni", sirka: 9 },
        { body: [[5, 80], [75, 80]], typ: "statni", navrh: true }] }, {}, "/");
    expect(svg.innerHTML).toMatch(/stroke-width="6.4"[^>]*stroke-dasharray="8 5"/);
    expect(svg.innerHTML).toMatch(/stroke-width="6"[^>]*stroke-dasharray="8 5"/);
    expect(svg.innerHTML).toMatch(/stroke="#683e30" stroke-width="7" stroke-linecap="round"/);
    expect(svg.innerHTML).toMatch(/stroke="#683e30" stroke-width="9" stroke-dasharray="8 3"/);
    expect(svg.innerHTML).toMatch(/stroke="#574769" stroke-width="1.45" stroke-dasharray="1 4"/);
  });

  it("keeps vector terrain, borders and parchment out of the elevated artwork preview", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { innerHTML: "", setAttribute: vi.fn() };
    const terrain = { innerHTML: "", setAttribute: vi.fn() };
    const { render } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string, terrain?: typeof svg) => void;
    };
    const geo = { sirka: 400, vyska: 300, rozptyl: false, symboly: [{ typ: "kotva", x: 50, y: 50 }] };
    render(svg, geo, {}, "/", terrain);
    expect(terrain.setAttribute).toHaveBeenCalledWith("viewBox", "0 0 400 300");
    expect(terrain.innerHTML.match(/<g data-atlas-base>/g)).toHaveLength(2);
    expect(terrain.innerHTML).toContain('data-sv-layer="hranice"');
    expect(terrain.innerHTML).not.toMatch(/data-atlas-art|data-asset-index/);
    expect(svg.innerHTML).toContain('data-asset-index="0"');
    expect(svg.innerHTML).not.toContain("data-atlas-base");
    render(svg, geo, {}, "/");
    expect(svg.innerHTML).toMatch(/data-atlas-base.*data-atlas-art.*data-atlas-base/s);
  });

  it("selects existing artwork by its painted footprint and replaces or hides generated artwork without duplicating it", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    type Sprite = { n: string; x: number; y: number; w: number; r: number; generated?: string; symbol?: number };
    const svg = { innerHTML: "", setAttribute() {}, querySelectorAll: () => [] } as {
      innerHTML: string; _svSpriteState?: { sprites: Sprite[] };
    };
    const { render, hitAsset } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
      hitAsset: (element: typeof svg, x: number, y: number) => number | import("./audit").WorldSymbol | undefined;
    };
    const castle = { typ: "hrad", x: 50, y: 70 };
    const geo = { sirka: 400, vyska: 300, rozptyl: false };
    const places = { separatePlaceLayer: true, illustratePlaces: true, mista: [{ typ: "mesto", nazev: "Zkušební město", x: 200, y: 210 }] };
    render(svg, { ...geo, symboly: [castle] }, places, "/");
    expect(hitAsset(svg, 50, 60)).toBe(0);
    const original = svg._svSpriteState!.sprites.find(s => s.generated)!;
    const generated = hitAsset(svg, original.x, original.y - 6);
    if (!generated || typeof generated === "number") throw new Error("Chybí automatická ilustrace");
    expect(generated.puvodniSprite?.klic).toBe(original.generated);
    const moved = { ...generated, id: "upravene", x: 230, m: 2, rot: 35 };
    render(svg, { ...geo, symboly: [castle, moved] }, places, "/");
    expect(svg._svSpriteState!.sprites.find(s => s.generated === original.generated)).toBeUndefined();
    expect(svg._svSpriteState!.sprites.find(s => s.symbol === 1)).toMatchObject({ n: original.n, x: 230, w: original.w * 2, r: 35 });
    render(svg, { ...geo, symboly: [castle, { ...moved, skryt: true }] }, places, "/");
    expect(svg._svSpriteState!.sprites).toHaveLength(1);
    render(svg, { ...geo, symboly: [castle] }, places, "/");
    expect(svg._svSpriteState!.sprites.some(s => s.generated === original.generated)).toBe(true);
  });

  it("keeps place artwork replacements across place moves and atlas views", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { setAttribute() {} } as { _svSpriteState?: { sprites: { generated?: string; symbol?: number }[] } };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    const place = { typ: "mesto", nazev: "Pevnost", x: 200, y: 150, jistota: "odhad" };
    const moved = { ...place, nazev: "Město", x: 270, ilustraceId: placeArtId(place) };
    const paint = (record = place, illustratePlaces = false, symboly: object[] = []) => {
      render(svg, { sirka: 400, vyska: 300, rozptyl: false, symboly }, { illustratePlaces, mista: [record] }, "/");
      return svg._svSpriteState!.sprites;
    };
    const [original] = paint(place, true);
    expect(paint()[0].generated).toBe(original.generated);
    expect(paint(moved)[0].generated).toBe(original.generated);
    for (const key of [original.generated, "pevnost:200:142:0", "mesto:200:156:0"]) {
      const replacement = { typ: "pevnost", x: 200, y: 142,
        puvodniSprite: { klic: key, sirka: 38, minNaObrazovce: 24, kotva: [.5, 1] } };
      expect(paint(moved, true, [{ ...replacement, skryt: true }])).toEqual([]);
      expect(paint(moved, false, [replacement])).toEqual([expect.objectContaining({ symbol: 0 })]);
    }
  });

  it("styles only the closest authored landmark and keeps the style available as a stamp", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { setAttribute() {} } as { _svSpriteState?: { sprites: { n: string; symbol?: number }[] } };
    const { render, assetCatalog } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
      assetCatalog: (root: string) => Parameters<typeof filterAssets>[0];
    };
    const primary = { typ: "velkomesto", x: 100, y: 99 };
    const symbols = [primary, { ...primary, x: 110 }, { typ: "silueta_mar_hattar", x: 170, y: 120 }];
    const draw = (items: object[]) => {
      render(svg, { sirka: 200, vyska: 200, rozptyl: false, symboly: items }, { separatePlaceLayer: true,
        mista: [{ typ: "mesto", nazev: "Werenor", x: 100, y: 100 }] }, "/");
      return svg._svSpriteState!.sprites.map(({ n, symbol }) => ({ n, symbol }));
    };
    expect(draw(symbols)).toEqual([
      { n: "silueta_werenor", symbol: 0 }, { n: "velkomesto", symbol: 1 }, { n: "silueta_mar_hattar", symbol: 2 },
    ]);
    expect(draw([{ ...primary, skryt: true }, ...symbols.slice(1)])).not.toContainEqual(
      expect.objectContaining({ n: "silueta_werenor" }),
    );
    expect(draw([...symbols, { ...primary, x: 180,
      puvodniSprite: { klic: 'misto:["Werenor",100,100]', sirka: 30, minNaObrazovce: 32, kotva: [.5, 1] } }]))
      .toContainEqual({ n: "silueta_werenor", symbol: 3 });
    expect(filterAssets(assetCatalog("/"), "Sídla", "Kop Aram")).toContainEqual(expect.objectContaining({
      id: "silueta_kop_aram", image: "/assets/svet/silueta_kop_aram.svg",
    }));
  });

  it("opens the place from either generated or authored artwork only where a visible pixel is painted", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { setAttribute() {} } as {
      _svSpriteState?: { images: Record<string, object>; hitPixel: object };
    };
    const { render, hitPlace } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
      hitPlace: (element: typeof svg, x: number, y: number) => object | undefined;
    };
    const town = { typ: "mesto", nazev: "Město", x: 100, y: 100 };
    const island = { typ: "mesto", nazev: "Kop Aram", x: 150, y: 120 };
    render(svg, { sirka: 200, vyska: 200, rozptyl: false, symboly: [{ typ: "kop_aram", x: 150, y: 120 }] },
      { separatePlaceLayer: true, illustratePlaces: true, mista: [town, island] }, "/");
    expect(hitPlace(svg, 100, 85)).toBeUndefined();
    const state = svg._svSpriteState!;
    let alpha = 255;
    state.images = { mesto: {}, silueta_kop_aram: {} };
    state.hitPixel = { clearRect() {}, drawImage() {}, getImageData: () => ({ data: [0, 0, 0, alpha] }) };
    expect(hitPlace(svg, 100, 85)).toBe(town);
    expect(hitPlace(svg, 150, 100)).toBe(island);
    alpha = 0;
    expect(hitPlace(svg, 150, 100)).toBeUndefined();
  });

  it.each([true, false])("uses the same owner for a stamp and the illustration it hides (satellite art: %s)", (illustratePlaces) => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { setAttribute() {} } as {
      _svSpriteState?: { sprites: { generated?: string; n: string; symbol?: number }[]; images: Record<string, object>; hitPixel: object };
    };
    const { render, hitPlace } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
      hitPlace: (element: typeof svg, x: number, y: number) => object | undefined;
    };
    const other = { typ: "sidlo", nazev: "Druhá vesnice", x: 113, y: 100 };
    const owner = { typ: "sidlo", nazev: "První vesnice", x: illustratePlaces ? 104 : 125, y: 100 };
    const stamp = { typ: "mesto", x: illustratePlaces ? 100 : 155, y: 100 };
    render(svg, { sirka: 200, vyska: 200, rozptyl: false, symboly: [stamp] },
      { illustratePlaces, mista: [other, owner] }, "/");
    const state = svg._svSpriteState!;
    state.images = { [state.sprites.find(s => s.symbol === 0)!.n]: {} };
    state.hitPixel = { clearRect() {}, drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) };
    expect(hitPlace(svg, stamp.x, 93)).toBe(owner);
    expect(state.sprites.filter(s => s.generated).map(s => s.generated)).toEqual([
      `misto:${JSON.stringify([other.nazev, other.x, other.y])}`,
    ]);
  });

  it.each(["poblíž Werenoru", "s klíčem sousední ilustrace", "bez Werenoru"])(
    "binds the Werenor silhouette by name, not proximity (%s)", (scenario) => {
      const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
      new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
      const svg = { setAttribute() {} } as {
        _svSpriteState?: { sprites: { generated?: string }[]; images: Record<string, object>; hitPixel: object };
      };
      const { render, hitPlace } = renderer.MontelienSvet as {
        render: (element: typeof svg, geometry: object, places: object, root: string) => void;
        hitPlace: (element: typeof svg, x: number, y: number) => object | undefined;
      };
      const werenor = { typ: "mesto", nazev: "Werenor", x: 110, y: 100 };
      const village = { typ: "sidlo", nazev: "Sousední vesnice", x: 102, y: 100 };
      const villageKey = `misto:${JSON.stringify([village.nazev, village.x, village.y])}`;
      const stamp = { typ: "silueta_werenor", x: 100, y: 100, ...(scenario === "s klíčem sousední ilustrace" && {
        puvodniSprite: { klic: villageKey, sirka: 52, minNaObrazovce: 32, kotva: [.5, 1] },
      }) };
      const named = scenario === "bez Werenoru" ? undefined : werenor;
      render(svg, { sirka: 200, vyska: 200, rozptyl: false, symboly: [stamp] },
        { separatePlaceLayer: true, illustratePlaces: true, mista: named ? [village, named] : [village] }, "/");
      const state = svg._svSpriteState!;
      state.images = { silueta_werenor: {} };
      state.hitPixel = { clearRect() {}, drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) };
      expect(hitPlace(svg, stamp.x, 85)).toBe(named);
      expect(state.sprites.filter(s => s.generated).map(s => s.generated)).toEqual([villageKey]);
    },
  );

  it("reorders generated artwork with the default layer, including across SVG symbols", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const vector = {
      dataset: { assetIndex: "1", artOrder: "" },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }),
      getAttribute: () => "1",
    };
    const svg = { setAttribute() {}, innerHTML: "", querySelectorAll: () => [vector] } as {
      innerHTML: string; _svSpriteState?: { sprites: { symbol?: number; generated?: string; opacity?: number }[] };
    };
    const { render, hitAsset } = renderer.MontelienSvet as {
      render: (element: typeof svg, geometry: object, places: object, root: string) => void;
      hitAsset: (element: typeof svg, x: number, y: number, cx: number, cy: number) => unknown;
    };
    const defaultLayer = { id: "ilustrace", viditelna: true, kryti: .65 };
    const otherLayer = { id: "other", viditelna: true, kryti: 1 };
    const paint = (vrstvy: object[]) => {
      render(svg, { sirka: 400, vyska: 300, rozptyl: false, vrstvy,
        symboly: [{ typ: "hora", x: 200, y: 142, vrstva: "other" }, { typ: "kotva", x: 200, y: 143, vrstva: "other" }] },
      { illustratePlaces: true, mista: [{ typ: "mesto", nazev: "Město", x: 200, y: 150 }] }, "/");
      vector.dataset.artOrder = svg.innerHTML.match(/data-art-order="(\d+)" data-asset-index="1"/)![1];
      return svg._svSpriteState!.sprites;
    };
    expect(paint([defaultLayer, otherLayer]).map(s => s.symbol)).toEqual([undefined, 0]);
    expect(hitAsset(svg, 200, 135, 200, 135)).toBe(1);
    expect(paint([otherLayer, defaultLayer])).toEqual([
      expect.objectContaining({ symbol: 0 }),
      expect.objectContaining({ generated: expect.any(String), opacity: .65 }),
    ]);
    expect(svg.innerHTML).toMatch(/data-asset-index="1"[^>]*\/><foreignObject id="sv-spr-1"/);
    expect(hitAsset(svg, 200, 135, 200, 135)).toMatchObject({ typ: "mesto" });
    expect(paint([otherLayer, { ...defaultLayer, viditelna: false }]).map(s => s.symbol)).toEqual([0]);
  });

  it("keeps connected borders in sync in the drawing editor", () => {
    const renderer = {} as Record<string, unknown>;
    new Function("window", read("svet.js"))(renderer);
    const { syncBorderBody } = renderer.MontelienSvet as { syncBorderBody: (borders: Border[], changed: Border, body: Point[]) => Set<Border> };
    const a: Border = { junctionEnd: "link", body: [[0,0],[2,2]] };
    const b: Border = { junctionStart: "link", body: [[2,2],[2,2],[3,4],[4,5]] };
    const coincident: Border = { body: [[2,2],[1,4]] };
    expect(syncBorderBody([a,b,coincident], a, [[0,0],[3,2]])).toEqual(new Set([a,b]));
    expect(a.body).toEqual([[0,0],[3,2]]);
    expect(b.body).toEqual([[3,2],[3,2],[3,4],[4,5]]);
    expect(coincident.body).toEqual([[2,2],[1,4]]);
  });

  it("renders custom and hidden labels in the standalone atlas", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    new Function("window", "Image", "requestAnimationFrame", ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n"))(renderer, class {}, () => 0);
    const svg = { innerHTML: "", setAttribute() {} };
    const { render } = renderer.MontelienSvet as { render: (element: typeof svg, geometry: object, places: object, root: string) => void };
    const place = (nazev: string, popisek: object) => ({ nazev, x: 30, y: 50, typ: "mesto", popisek });
    render(svg, { sirka: 200, vyska: 150, rozptyl: false }, { mista: [
      place("Město", { text: "Nový & čitelný" }), place("Neviditelné", { text: "Skrytý text", skryt: true }),
      place("Původní", { text: "", skryt: false }),
    ] }, "/");
    expect(svg.innerHTML).toContain(">Nový &amp; čitelný</text>");
    expect(svg.innerHTML).toContain(">Původní</text>");
    expect(svg.innerHTML).not.toMatch(/>(Město|Skrytý text|Neviditelné)<\/text>/);
  });

  it("clears orphaned junctions when removing drawing borders and tolerates old orphan IDs", () => {
    const renderer = {} as Record<string, unknown>;
    new Function("window", read("svet.js"))(renderer);
    const { removeBorder } = renderer.MontelienSvet as { removeBorder: (borders: Border[], border: Border) => void };
    const a: Border = { junctionEnd: "triple", body: [[0,0],[2,2]] };
    const b: Border = { junctionStart: "triple", junctionEnd: "pair", body: [[2,2],[4,4]] };
    const c: Border = { junctionStart: "triple", body: [[2,2],[0,4]] };
    const d: Border = { junctionStart: "pair", body: [[4,4],[5,4]] };
    const borders = [a,b,c,d];
    expect(validateLines([b], [b], true)).toBeUndefined();
    removeBorder(borders, b);
    expect(borders).toEqual([a,c,d]);
    expect([a.junctionEnd, c.junctionStart, d.junctionStart]).toEqual(["triple","triple",undefined]);
    removeBorder(borders, a);
    expect(c.junctionStart).toBeUndefined();
    expect(validateLines(borders, borders, true)).toBeUndefined();
  });

  it("retains asset and layer edits through undo and drafts and rejects an edited base", () => {
    const layer: ArtLayer = { id: "forts", nazev: "Pevnosti", viditelna: true, zamcena: false, kryti: .5 };
    const source = { places: [], territories: [], symbols: [], geometry: { symboly: [], vrstvy: [layer] } };
    const draft = { ...emptyDraft(), geometry: { symboly: [{ typ: "hrad", id: "keep", vrstva: layer.id, x: 50, y: 60, m: 1.8, rot: 30 }] } };
    const old = newHistory();
    expect(undo(addStep(old, draft))).toEqual({ ...old, future: [draft] });
    vi.stubGlobal("localStorage", { getItem: () => serializeDraft(source, draft) });
    try {
      expect(restoreDraft("atlas", source)).toEqual({ draft, stale: 0 });
      expect(restoreDraft("atlas", { ...source, geometry: { ...source.geometry, symboly: [{ typ: "hrad", x: 1, y: 4 }] } }))
        .toEqual({ draft: emptyDraft(), stale: 1 });
    } finally { vi.unstubAllGlobals(); }
  });
});
