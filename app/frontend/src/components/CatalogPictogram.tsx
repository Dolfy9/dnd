export type CardMark = "die" | "shield" | "heart" | "medal" | "rune" | "gem";

const dice: Record<number, { outline: string; facets: string }> = {
  6: { outline: "M20 3 35 11v18l-15 8-15-8V11Z", facets: "m5 11 15 8 15-8M20 19v18" },
  8: { outline: "M20 2 35 20 20 38 5 20Z", facets: "M5 20h30M20 2l-7 18 7 18 7-18Z" },
  10: { outline: "M20 2 36 15l-4 11-12 12L8 26 4 15Z", facets: "m4 15 16 11 16-11M20 2l-8 15 8 21 8-21Z" },
  12: { outline: "M20 2 32 7l6 12-4 12-14 7-14-7-4-12L8 7Z", facets: "m20 8 12 8-5 14H13L8 16ZM20 2v6m12 8 6 3m-11 11 7 1m-21-1-7 1m2-15-6 3" },
};
const rarityColors: Record<string, string> = {
  common: "#e7d9b9", uncommon: "#a9d69c", rare: "#91c9f1",
  "very rare": "#d7b2fc", legendary: "#ffbe76", artifact: "#ff9c9c", varies: "#cfb4ef",
};

const silhouettes: Record<Exclude<CardMark, "die">, { outline: string; facets?: string }> = {
  shield: { outline: "M20 3c5 3 9 4 15 4v12c0 8-6 14-15 18C11 33 5 27 5 19V7c6 0 10-1 15-4Z" },
  heart: { outline: "M20 36C16 32 3 24 3 14 3 5 14 2 20 10 26 2 37 5 37 14c0 10-13 18-17 22Z" },
  medal: { outline: "M20 2l5 4 7 1 2 6 4 7-4 6-2 7-7 1-5 4-5-4-7-1-2-7-4-6 4-7 2-6 7-1Z", facets: "M20 7a13 13 0 1 1 0 26 13 13 0 1 1 0-26Z" },
  rune: { outline: "M20 2a18 18 0 1 1 0 36 18 18 0 1 1 0-36Z", facets: "M20 5l15 15-15 15L5 20ZM9 9l4 4m14 14 4 4m0-22-4 4m-14 14-4 4" },
  gem: { outline: "M10 6h20l8 10-18 19L2 16Z", facets: "M2 16h36M10 6l4 10 6 19 6-19 4-10M14 16l6-10 6 10" },
};

export default function CatalogPictogram({ mark, value }: { mark: CardMark; value: string }) {
  const shown = mark === "rune" ? (/^cantrip$/i.test(value) ? "0" : value.replace(/^level\s+/i, "")) : value;
  const die = mark === "die" ? Number(/^d?(\d+)$/i.exec(value)?.[1]) : 0;
  const shape = mark === "die" ? dice[die] : silhouettes[mark];
  if (!shape || (mark !== "gem" && !/^\d+(?:\/\d+)?$/.test(die ? String(die) : shown))) return null;
  const glyph = die ? String(die) : shown;
  return <svg className="catalog-pictogram" data-mark={mark === "die" ? `d${die}` : mark}
    aria-hidden="true" viewBox="0 0 40 40" style={mark === "gem" ? { color: rarityColors[value.toLowerCase()] } : undefined}>
    <path className="catalog-pictogram-rim" d={shape.outline} />
    {shape.facets && <path className="catalog-pictogram-facets" d={shape.facets} />}
    {mark !== "gem" && <text x="20" y="20" dy=".33em" textAnchor="middle"
      fontSize={die ? 23 : glyph.length > 2 ? 15 : 19}>{glyph}</text>}
  </svg>;
}
