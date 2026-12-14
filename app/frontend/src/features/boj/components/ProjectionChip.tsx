/* Chip v toolbaru boje: co zrovna ukazuje hlavní obrazovka hráčů.
 * Jantar = promítá se něco jiného (klik promítne tento boj). */
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MonitorUp } from "lucide-react";
import { projectToScreen, screenQK, useDisplayChannel, useDisplayScreen } from "../../obrazovka/api";
import type { DisplayContent } from "../../obrazovka/types";

const MODE_LABEL: Record<string, string> = {
  prazdna: "prázdnou obrazovku",
  obrazek: "obrázek",
  text: "text",
  stranka: "stránku",
};

export function ProjectionChip({ bid, onToast }: { bid: string; onToast: (msg: string, kind?: "ok" | "err" | "info") => void }) {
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
  const projected = (c.mode === "boj" || c.mode === "iniciativa") && c.battle_id === bid;

  if (projected) {
    const cam = c.options?.camera ?? "pj";
    const label = cam === "pj"
      ? `Promítá se · kamera sdílena${connected ? ` ● ${connected}` : ""}`
      : cam === "tah" ? "Promítá se · kamera: sledovat tah" : "Promítá se · kamera: celá mapa";
    return <span className={`boj-projchip ok`} title="Tento boj se promítá na hlavní obrazovce hráčů"><MonitorUp size={13} /> {label}</span>;
  }

  const what = (c.mode === "boj" || c.mode === "iniciativa")
    ? (resolved?.name || "jiný boj")
    : c.mode === "stranka" ? `stránku ${resolved?.title || ""}`.trim() : (MODE_LABEL[c.mode] || c.mode);
  return (
    <button className="boj-projchip warn" title="Obrazovka promítá něco jiného — klik promítne tento boj"
      onClick={() => {
        void projectToScreen(qc, "hlavni", { mode: "boj", battle_id: bid })
          .then(() => onToast("Boj se promítá na obrazovce hráčů", "ok"))
          .catch((e) => onToast(e instanceof Error ? e.message : "Promítání selhalo", "err"));
      }}>
      <MonitorUp size={13} /> Obrazovka ukazuje: {what}
    </button>
  );
}
