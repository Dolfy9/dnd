/* Čistá logika obrazovky hráčů: iniciativa, veřejné HP, scroll, přechody. */
import type { StavBoje, Token } from "../boj/types";
import { byId } from "../boj/rules/turn";
import { hpDescription, publicHpFraction } from "../boj/components/combatHudModel";
import type { DisplayContent, DisplayMode, DisplayResolved } from "./types";

/** Žetony v pořadí iniciativy (S.ord je u player_view už přeindexované). */
export function initiativeList(S: StavBoje | null | undefined): Token[] {
  if (!S) return [];
  const out: Token[] = [];
  for (const id of S.ord || []) {
    const t = byId(S, id);
    if (t) out.push(t);
  }
  // pojistka: žetony mimo ord (nemělo by nastat u player_view) přidej na konec
  const seen = new Set(S.ord || []);
  for (const t of S.tok || []) if (!seen.has(t.id)) out.push(t);
  return out;
}

/** Aktivní žeton podle S.turn. */
export function activeToken(S: StavBoje | null | undefined): Token | undefined {
  if (!S || S.turn == null || S.turn < 0) return undefined;
  return byId(S, (S.ord || [])[S.turn]);
}

/** Dalších n žetonů na tahu: cyklicky za aktivním, přeskakuje mrtvé i samotného aktivního. */
export function upcoming(S: StavBoje | null | undefined, n: number): Token[] {
  const list = initiativeList(S);
  if (!S || S.turn == null || S.turn < 0 || !list.length) return [];
  const out: Token[] = [];
  const activeId = list[S.turn]?.id;
  for (let k = 1; out.length < n && k <= list.length; k++) {
    const t = list[(S.turn + k) % list.length];
    if (t && t.id !== activeId && !t.dead) out.push(t);
  }
  return out;
}

/** Veřejné HP: družina má přesná čísla, ostatní jen slovní stav — nikdy čísla. */
export type PublicHp =
  | { kind: "exact"; hp: number; max: number; frac: number }
  | { kind: "bucket"; label: string; frac: number };

export function publicHp(t: Token): PublicHp {
  if (t.side === "druzina") {
    const max = Math.max(1, t.max ?? 1);
    const hp = t.hp ?? 0;
    return { kind: "exact", hp, max, frac: Math.max(0, Math.min(1, hp / max)) };
  }
  return { kind: "bucket", label: hpDescription(t), frac: publicHpFraction(t) };
}

/** Posuv obsahu 0..1 → pixelový offset scrollu. */
export function scrollOffset(scroll: number, contentH: number, viewH: number): number {
  const range = Math.max(0, contentH - viewH);
  return Math.max(0, Math.min(1, scroll)) * range;
}

/** Efektivní mód pro vykreslení: bez resolved dat je stránka/boj prázdná. */
export function effectiveMode(content: DisplayContent | undefined, resolved: DisplayResolved | undefined): DisplayMode {
  const mode = content?.mode ?? "prazdna";
  if (mode === "stranka" && resolved && !resolved.html) return "prazdna";
  if (mode === "text" && resolved && !resolved.html) return "prazdna";
  if ((mode === "boj" || mode === "iniciativa") && resolved && !resolved.battle_id) return "prazdna";
  if (mode === "mapa" && resolved && !resolved.map_id) return "prazdna";
  if (mode === "obrazek" && resolved && !resolved.src) return "prazdna";
  return mode;
}

/** Klíč přechodu (crossfade): změní se při změně módu nebo "scény" v rámci módu. */
export function transitionKey(content: DisplayContent | undefined): string {
  if (!content) return "none";
  const c = content;
  switch (c.mode) {
    case "boj":
    case "iniciativa": return `${c.mode}:${c.battle_id}`;
    case "mapa": return `mapa:${c.map_id}`;
    case "stranka": return `stranka:${c.page_path}`;
    case "obrazek": return `obrazek:${c.image}`;
    case "text": return `text:${c.title}`;
    default: return "prazdna";
  }
}

/** Zdroj obrázku: /repo/... nebo absolutní URL; cokoli jiného → repo path. */
export function imageSrc(image: string | undefined, resolvedSrc?: string): string {
  if (resolvedSrc) return resolvedSrc;
  const s = (image || "").trim();
  if (!s) return "";
  if (/^https?:\/\//.test(s) || s.startsWith("/repo/")) return s;
  return `/repo/${s.replace(/^\/+/, "")}`;
}
