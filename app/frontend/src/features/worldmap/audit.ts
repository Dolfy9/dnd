import type { WorldPlace } from "./places";
import { validateLines } from "../../../../../web/assets/svet_topology.js";

export type Point = [number, number];
export type Territory = { nazev: string; body?: Point[][]; pas?: (Point[] | Point[][])[]; pozn?: string; _uzemi?: string; barva?: string };
export type WorldLine = { body: Point[]; id?: string; typ?: string; pozn?: string; navrh?: boolean; carkovana?: boolean; sirka?: number };
export type Border = WorldLine & { junctionStart?: string; junctionEnd?: string };
export type Area = { typ: string; body: Point[]; zdroj?: string; stetec?: boolean };
export type WorldSymbol = { typ: string; pozn?: string; x: number; y: number; id?: string; vrstva?: string; m?: number; rot?: number; zrcadlo?: boolean;
  puvodniSprite?: { klic: string; sirka: number; minNaObrazovce: number; kotva: Point; tmavy: boolean }; skryt?: boolean };
export type ArtLayer = { id: string; nazev: string; viditelna: boolean; zamcena: boolean; kryti: number };
export interface WorldGeometry { sirka: number; vyska: number; pevnina?: Area[]; zeme?: Territory[]; oblasti?: Area[]; symboly?: WorldSymbol[]; hranice?: Border[]; vrstvy?: ArtLayer[]; cesty?: WorldLine[]; reky?: WorldLine[] }
export type Correction = {
  vrstva: "mista" | "symboly"; nazev: string; typ: string; puvodni: Point; nova: Point; duvod: string; vzdalenost: number;
};
export const samePoint = ([x, y]: Point, [xx, yy]: Point) => x === xx && y === yy;

export function correctionTarget(entry: Correction, records: readonly (WorldSymbol & { nazev?: string })[], point: Point) {
  const matches = records.flatMap((r, i) => r.typ === entry.typ &&
    (entry.vrstva === "mista" ? r.nazev : r.pozn) === entry.nazev && samePoint([r.x, r.y], point) ? [i] : []);
  return matches.length === 1 ? matches[0] : -1;
}
export type Finding = { index: number; issues: string[]; actual: string[]; expected?: string; proposal?: Point };
type Contains = (x: number, y: number) => boolean;
const MENKANT = "03_Mesta/Mesto_Menkant.md";
const MENKANT_ISLAND_ANCHOR: Point = [1060, 1327];

export function ringContains(ring: Point[], [x, y]: Point) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function territoryRings(z: Territory): Point[][] {
  if (Array.isArray(z.body) && z.body.length) return z.body;
  const out: Point[][] = [];
  for (const group of z.pas ?? []) {
    if (!Array.isArray(group)) continue;
    const ring = typeof group[0]?.[0] === "number" ? group as Point[] : (group as Point[][])[0];
    if (Array.isArray(ring) && ring.length >= 3) out.push(ring);
  }
  return out;
}

export function territoryAt(zones: Territory[], point: Point) {
  return zones.find(z => territoryRings(z).reduce((inside, ring) => inside !== ringContains(ring, point), false));
}

export function validateTerritoryContours(zones: Territory[], base: Territory[]) {
  for (const [i, zone] of zones.entries()) {
    const rings = territoryRings(zone), original = territoryRings(base[i] ?? zone);
    for (const [r, ring] of rings.entries()) {
      if (base[i] && ring === original[r]) continue;
      if (new Set(ring.map(p => p.join(","))).size < 3 || validateLines([{ body: [...ring, ring[0]] }], [], false)) {
        return `Obrys území se kříží nebo je neplatný: ${zone.nazev} (${r + 1}. prstenec).`;
      }
    }
  }
}

const countryByLore: Record<string, string> = {
  [MENKANT]: "Svobodné Jižní ostrovy",
  "03_Mesta/Mesto_Mictima.md": "Nöet",
  "03_Mesta/Mesto_Miria.md": "Svobodné Město Miria",
  "03_Mesta/Mesto_Imonir.md": "Imonir",
  "03_Mesta/Mesto_Pertam.md": "Zairam",
  "03_Mesta/Pevnost_Orden.md": "Orden",
  "03_Mesta/Mesto_Tel_Palentin.md": "Nölien",
  "03_Mesta/Mesto_Werenor.md": "Briria",
  "03_Mesta/Mesto_Wortmir.md": "Khärghe Zhia",
  "03_Mesta/Mesto_Yotter.md": "Mönohen",
  "03_Mesta/Mesto_Kaer.md": "Khearaz",
  "03_Mesta/Mesto_Dar_Kemmar.md": "Knärghe Zhia",
  "03_Mesta/Mesto_Octowerin.md": "Briria",
  "03_Mesta/Mesto_Owappa.md": "Laertmund",
  "01_Svet/Mista/Urkal.md": "Khärghe Zhia",
  "01_Svet/Mista/Vychodni_hvozd.md": "Mönohen",
  "01_Svet/Mista/Trosky_Draaru.md": "Dräar",
  "01_Svet/Mista/Divoky_Sever.md": "Divoký Sever",
};
const analysisPlaces: Record<string, string> = { "Svatyně torii": "Zairam", "Zřícený chrám v pralese": "Nöet" };
const water = new Set(["Lodě", "Mořský had", "Okřídlený démon", "Velký vír", "Vrak"]);
const islands = new Set(["Banerbo", "Svobodné Jižní ostrovy"]);

function coverage(p: WorldPlace, montelien: boolean) {
  const name = p.nazev;
  const label = p.typ === "zeme" && montelien && islands.has(name);
  return {
    expected: label || p.typ === "more" ? undefined : p.typ === "zeme" ? name :
      montelien ? countryByLore[p.odkaz ?? ""] || analysisPlaces[name] : undefined,
    surface: p.typ === "more" || (montelien && water.has(name)) ? false :
      label || (montelien && name === "Most Kop Aramu") ? undefined : true,
  };
}

function stencil(width: number, height: number, layers: { rings: Point[][]; land: boolean }[]): Contains {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return () => false;
  for (const { rings, land } of layers) {
    ctx.globalCompositeOperation = land ? "source-over" : "destination-out";
    ctx.beginPath();
    for (const ring of rings) {
      if (ring.length < 3) continue;
      ctx.moveTo(ring[0][0], ring[0][1]);
      for (const [x, y] of ring.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
    }
    ctx.fill("evenodd");
  }
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const bits = new Uint8Array(Math.ceil(width * height / 8));
  for (let i = 0; i < width * height; i++) if (pixels[4 * i + 3] >= 128) bits[i >> 3] |= 1 << (i & 7);
  return (x, y) => {
    if (!Number.isFinite(x + y) || x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = Math.floor(y) * width + Math.floor(x);
    return !!(bits[i >> 3] & (1 << (i & 7)));
  };
}

export function nearestPoint(x: number, y: number, width: number, height: number, accepts: Contains): Point | undefined {
  if (!Number.isFinite(x + y)) return;
  const cx = Math.max(0, Math.min(width - 1, Math.round(x))), cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  let best: Point | undefined, bestDist = Infinity;
  function check(px: number, py: number) {
    if (px < 0 || px >= width || py < 0 || py >= height) return;
    const d = (x - px) ** 2 + (y - py) ** 2;
    if (d < bestDist && accepts(px, py)) { best = [px, py]; bestDist = d; }
  }
  const originDistance = Math.hypot(cx - x, cy - y);
  for (let r = 0; r < Math.max(width, height) && r <= Math.sqrt(bestDist) + originDistance + 1; r++) {
    for (let dx = -r; dx <= r; dx++) {
      check(cx + dx, cy - r);
      if (r) check(cx + dx, cy + r);
    }
    for (let dy = 1 - r; dy < r; dy++) {
      check(cx - r, cy + dy); check(cx + r, cy + dy);
    }
  }
  return best;
}

export function createWorldAudit(geo: WorldGeometry, montelien: boolean) {
  const { sirka: w, vyska: h } = geo;
  if (!geo.pevnina?.length || w < 1 || h < 1 || w * h > 16_000_000) return null;
  const land = stencil(w, h, geo.pevnina.map((f) => ({ rings: [f.body], land: f.typ !== "jezero" })));
  const island = montelien && geo.pevnina.find(f => f.typ !== "jezero" && ringContains(f.body, MENKANT_ISLAND_ANCHOR));
  const menkantIsland = island ? stencil(w, h, [{ rings: [island.body], land: true }]) : undefined;
  const territories = (geo.zeme || []).filter((z) => z.body?.length).map((z) => ({
    name: z.nazev, contains: stencil(w, h, [{ rings: z.body!, land: true }]),
  }));
  const areas = new Map<string, Contains>();
  for (const source of new Set((geo.oblasti || []).map((a) => a.zdroj).filter(Boolean) as string[])) {
    areas.set(source, stencil(w, h, (geo.oblasti || []).filter((a) => a.zdroj === source).map((a) => ({ rings: [a.body], land: true }))));
  }
  const offsets: Point[] = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]];
  return (places: WorldPlace[]): Finding[] => places.flatMap((p, index) => {
    const { expected, surface } = coverage(p, montelien);
    const actual = territories.filter((z) => z.contains(p.x, p.y)).map((z) => z.name);
    const country = p.odkaz === MENKANT && menkantIsland
      ? { name: expected!, contains: menkantIsland }
      : territories.find((z) => z.name === expected);
    const area = p.typ === "misto" ? areas.get(p.odkaz ?? "") : undefined;
    const issues = [];
    if (surface === true && !land(p.x, p.y)) issues.push("Bod ve vodě");
    if (surface === false && land(p.x, p.y)) issues.push("Vodní bod na pevnině");
    if (country && !country.contains(p.x, p.y)) issues.push("Mimo uvedené území");
    if (area && !area(p.x, p.y)) issues.push("Mimo navrženou oblast");
    if (!issues.length) return [];
    if (expected && !country) issues.push("Území nemá ověřitelný polygon");
    const accepts: Contains = (x, y) => offsets.every(([dx, dy]) => {
      const xx = x + dx, yy = y + dy;
      return xx >= 0 && yy >= 0 && xx < w && yy < h && (surface === undefined || land(xx, yy) === surface)
        && (!country || country.contains(xx, yy)) && (!area || area(xx, yy));
    });
    return [{ index, issues, actual, expected, proposal: nearestPoint(p.x, p.y, w, h, accepts) }];
  });
}
