import { describe, expect, it } from "vitest";
// @ts-ignore Vitest Node environment
import { readFileSync } from "node:fs";

const assets = new URL("../../../../../web/assets/", import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, assets), "utf8");

describe("painted atlas artwork", () => {
  it("keeps the art separable from parchment and fills towns without matching artwork", () => {
    const renderer = { SVET_PALETA: JSON.parse(read("svet/paleta.json")) } as Record<string, unknown>;
    const scripts = ["svet_symboly.js", "svet/sprity.js", "svet.js"].map(read).join("\n");
    new Function("window", "Image", scripts)(renderer, class {});
    const svg = { innerHTML: "", setAttribute() {} } as {
      innerHTML: string;
      setAttribute: () => void;
      _svSpriteState?: { sprites: { n: string; x: number; minScreen: number }[] };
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
      expect.objectContaining({ n: "kop_aram", x: 200 }),
    ]);
  });
});
