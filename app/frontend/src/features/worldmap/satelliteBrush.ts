import type { Area } from "./audit";

const ground: Record<string, [number, number, number]> = {
  les: [46, 79, 55], hory: [106, 104, 92], poust: [169, 126, 78], ledovec: [195, 215, 221],
  bazin: [77, 84, 55], louky: [105, 116, 71], pevnina: [116, 123, 78],
};
const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
};
function fill(ctx: CanvasRenderingContext2D, area: Area) {
  if (area.body.length < 3) return;
  ctx.beginPath();
  area.body.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
  ctx.closePath();
  ctx.fill();
}

export function satelliteBrushImage(w: number, h: number, coasts: Area[], biomes: Area[]): string | undefined {
  if (![...coasts, ...biomes].some(a => a.stetec)) return;
  const output = canvas(w, h), relief = canvas(w, h), land = canvas(w, h);
  const ctx = output.getContext("2d"), detail = relief.getContext("2d"), mask = land.getContext("2d");
  if (!ctx || !detail || !mask) return;
  const textures = new Map<string, CanvasPattern>();
  function paint(color: string) {
    if (textures.has(color)) return textures.get(color)!;
    const c = canvas(128, 128), t = c.getContext("2d")!, img = t.createImageData(128, 128);
    const paintedWater = color === "jezero", hills = color === "hory";
    const rgb = paintedWater ? [22, 73, 94] : ground[color] ?? ground.louky;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const i = (y * 128 + x) * 4, fine = ((Math.imul(x + 19, y + 29) * 13171) % 53) / 53 - .5;
      const broad = Math.sin(x * Math.PI / 16) * Math.cos(y * Math.PI / 32);
      const ridges = Math.sin((x + y) * Math.PI / 8 + broad * 1.5) * (hills ? 15 : 2);
      const light = broad * 7 + fine * 11 + ridges;
      for (let k = 0; k < 3; k++) img.data[i + k] = rgb[k] + light;
      img.data[i + 3] = 255;
    }
    t.putImageData(img, 0, 0);
    const result = ctx!.createPattern(c, "repeat")!;
    textures.set(color, result);
    return result;
  }
  for (const coast of coasts) {
    mask.globalCompositeOperation = coast.typ === "jezero" ? "destination-out" : "source-over";
    fill(mask, coast);
    if (coast.stetec) { ctx.fillStyle = paint(coast.typ); fill(ctx, coast); }
  }
  for (const biome of biomes) if (biome.stetec) {
    detail.fillStyle = paint(biome.typ);
    fill(detail, biome);
  }
  detail.globalCompositeOperation = "destination-in";
  detail.drawImage(land, 0, 0);
  ctx.drawImage(relief, 0, 0);
  return output.toDataURL();
}
