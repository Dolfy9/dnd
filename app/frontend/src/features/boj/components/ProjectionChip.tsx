/* Chip v toolbaru boje/mapy: co zrovna ukazuje hlavní obrazovka hráčů.
 * Jantar = promítá se něco jiného (klik promítne tento cíl — boj nebo základní mapu). */
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MonitorUp } from "lucide-react";
import { projectToScreen, screenQK, useDisplayChannel, useDisplayScreen } from "../../obrazovka/api";
import type { DisplayContent } from "../../obrazovka/types";

const MODE_LABEL: Record<string, string> = {
  prazdna: "prázdnou obrazovku",
  mapa: "jinou mapu",
  obrazek: "obrázek",
  text: "text",
  stranka: "stránku",
};

export type ProjectionTarget = { battle: string } | { map: string };

export function ProjectionChip({ target, onToast }: { target: ProjectionTarget; onToast: (msg: string, kind?: "ok" | "err" | "info") => void }) {
  const qc = useQueryClient();
  const screen = useDisplayScreen("hlavni");
  useDisplayChannel("hlavni", useCallback((event: string) => {
    if (event === "state" || event === "presence") {
      void qc.invalidateQueries({ queryKey: screenQK("hlavni") });
    }
  }, [qc]), undefined, true);

  const c: DisplayContent | undefined = screen.data?.content;
  if (!c) return null;
  const resolved = screen.data?.resolved;
  const connected = screen.data?.connected ?? 0;
  const projected = "battle" in target
    ? (c.mode === "boj" || c.mode === "iniciativa") && c.battle_id === target.battle
    : c.mode === "mapa" && c.map_id === target.map;

  if (projected) {
    const cam = c.options?.camera ?? "pj";
    const label = cam === "pj"
      ? `Promítá se · kamera sdílena${connected ? ` ● ${connected}` : ""}`
      : cam === "tah" ? "Promítá se · kamera: sledovat tah" : "Promítá se · kamera: celá mapa";
    return <span className={`boj-projchip ok`} title="Promítá se na hlavní obrazovce hráčů"><MonitorUp size={13} /> {label}</span>;
  }

  const what = (c.mode === "boj" || c.mode === "iniciativa" || c.mode === "mapa")
    ? (resolved?.name || MODE_LABEL[c.mode] || c.mode)
    : c.mode === "stranka" ? `stránku ${resolved?.title || ""}`.trim() : (MODE_LABEL[c.mode] || c.mode);
  const content: Partial<DisplayContent> = "battle" in target
    ? { mode: "boj", battle_id: target.battle }
    : { mode: "mapa", map_id: target.map };
  const verb = "battle" in target ? "Boj" : "Mapa";
  return (
    <button className="boj-projchip warn" title="Obrazovka promítá něco jiného — klik promítne tento obsah"
      onClick={() => {
        void projectToScreen(qc, "hlavni", content)
          .then(() => onToast(`${verb} se promítá na obrazovce hráčů`, "ok"))
          .catch((e) => onToast(e instanceof Error ? e.message : "Promítání selhalo", "err"));
      }}>
      <MonitorUp size={13} /> Obrazovka ukazuje: {what}
    </button>
  );
}
