/* Detekce nového buildu frontendu: server posílá X-Montelien-Build na /api/*.
 * První viděné id = "náš" build; liší-li se pozdější → zastaralé JS → banner/reload. */
import { useEffect, useSyncExternalStore } from "react";
import { get } from "./api";

/** Build tohoto běžícího JS = název hlavního skriptu z index.html, který ho načetl (ve vite dev null). */
export function ownBuild(doc: Pick<Document, "querySelector"> | undefined = typeof document === "undefined" ? undefined : document): string | null {
  const src = doc?.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute("src") || "";
  const m = /\/assets\/(index-[^/]+\.js)$/.exec(src);
  return m ? m[1] : null;
}

let initial: string | null = ownBuild();
let latest: string | null = null;

export type BuildStatus = "unknown" | "same" | "different";

export function buildStatus(init: string | null, cur: string | null): BuildStatus {
  if (!init || !cur) return "unknown";
  return init === cur ? "same" : "different";
}

const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Zaznamená build id z response headeru /api/* (první se bere jako aktuální). */
export function noteBuild(v: string | null | undefined) {
  if (!v) return;
  const changed = latest !== v;
  latest = v;
  if (changed) emit();
}

export const status = (): BuildStatus => buildStatus(initial, latest);
export const latestBuild = () => latest;

export function subscribeBuild(fn: () => void) {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

export async function checkBuild(): Promise<BuildStatus> {
  try {
    const r = await get<{ build: string }>("/api/build");
    noteBuild(r.build);
  } catch { /* offline/server starší — necháme být */ }
  return status();
}

export function useBuildStatus(): BuildStatus {
  return useSyncExternalStore(subscribeBuild, status);
}

/** 60 s polling + kontrola při návratu do viditelného okna. */
export function useBuildWatcher() {
  useEffect(() => {
    const t = setInterval(() => void checkBuild(), 60_000);
    const onVis = () => { if (document.visibilityState === "visible") void checkBuild(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, []);
}

// ---------- flush před reloadem (BattlePage nechť uloží rozpracované změny) ----------
let flushFn: (() => Promise<unknown>) | null = null;
export function registerFlush(fn: () => Promise<unknown>) {
  flushFn = fn;
  return () => { if (flushFn === fn) flushFn = null; };
}
export async function runFlush() {
  try { await flushFn?.(); } catch { /* flush selhal — reload stejně */ }
}

// ---------- obrazovka: jeden reload na build id, nikdy loop ----------
const OBR_BUILD_KEY = "montelien-obr-build";

/** true = reloadni (a build id je už zapsané); false = nic/stejné/už reloadováno. */
export function displayShouldReload(
  newBuild: string | null | undefined,
  store: Pick<Storage, "getItem" | "setItem">,
): boolean {
  if (!newBuild) return false;
  if (store.getItem(OBR_BUILD_KEY) === newBuild) return false;
  store.setItem(OBR_BUILD_KEY, newBuild);
  return true;
}
