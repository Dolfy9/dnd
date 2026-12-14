/* API + WebSocket pro obrazovku hráčů. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { get, put } from "../../api";
import type { CameraRect } from "../boj/components/MapCamera";
import { EMPTY_CONTENT } from "./types";
import type { DisplayBattle, DisplayContent, DisplayScreen } from "./types";

export const screenQK = (sid: string) => ["display-screen", sid];
export const battleQK = (sid: string) => ["display-battle", sid];

export function useDisplayScreen(sid: string) {
  return useQuery({
    queryKey: screenQK(sid),
    queryFn: () => get<DisplayScreen>(`/api/display/${sid}`),
    staleTime: 5_000,
  });
}

/** Stav promítaného boje — vždy player-safe (server filtruje i pro DM cookie). */
export function useDisplayBattle(sid: string, enabled: boolean) {
  return useQuery({
    queryKey: battleQK(sid),
    queryFn: () => get<DisplayBattle>(`/api/display/${sid}/battle`),
    enabled,
    staleTime: 5_000,
  });
}

/** WS kanál display:<sid> s auto-reconnectem (backoff 1s → 10s).
 *  onEvent("state"|"battle"|"presence") → refetch; onStatus(false/true) → indikace spojení.
 *  preview=true označí odběr jako náhled — nepočítá se do počtu připojených displejů. */
export function useDisplayChannel(
  sid: string,
  onEvent: (event: string, data: unknown) => void,
  onStatus?: (connected: boolean) => void,
  preview?: boolean,
) {
  const cbRef = useRef(onEvent);
  const stRef = useRef(onStatus);
  cbRef.current = onEvent;
  stRef.current = onStatus;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      ws.onopen = () => {
        attempt = 0;
        stRef.current?.(true);
        ws!.send(JSON.stringify({ op: "sub", channel: `display:${sid}`, preview: !!preview }));
      };
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data);
          if (m.channel === `display:${sid}`) cbRef.current(m.event, m.data);
        } catch { /* špatný paket */ }
      };
      ws.onclose = () => {
        stRef.current?.(false);
        if (closed) return;
        attempt++;
        const wait = Math.min(10_000, 1000 * 2 ** Math.min(attempt - 1, 4));
        timer = setTimeout(connect, wait);
      };
      ws.onerror = () => ws?.close();
    };
    connect();

    const onVis = () => {
      if (document.visibilityState === "visible" && ws && ws.readyState !== WebSocket.OPEN) {
        ws.close();
        clearTimeout(timer);
        connect();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
      ws?.close();
    };
  }, [sid, preview]);
}

/** Zapojení: screen + battle refetch na WS události a návrat do viditelného okna. */
export function useDisplay(sid: string, preview?: boolean) {
  const qc = useQueryClient();
  const screen = useDisplayScreen(sid);
  const mode = screen.data?.content.mode;
  const battleEnabled = mode === "boj" || mode === "iniciativa";
  const battle = useDisplayBattle(sid, battleEnabled);
  const [connected, setConnected] = useState(true);
  const [camRect, setCamRect] = useState<CameraRect | null>(null);

  // klíč kamery aktuálně promítaného cíle: "boj:<id>" / "mapa:<id>"
  const targetRef = useRef<string | null>(null);
  targetRef.current = (() => {
    const c = screen.data?.content;
    if (!c) return null;
    if ((c.mode === "boj" || c.mode === "iniciativa") && c.battle_id) return `boj:${c.battle_id}`;
    if (c.mode === "mapa" && c.map_id) return `mapa:${c.map_id}`;
    return null;
  })();

  const onEvent = useCallback((event: string, data: unknown) => {
    if (event === "state") void qc.invalidateQueries({ queryKey: screenQK(sid) });
    if (event === "battle") void qc.invalidateQueries({ queryKey: battleQK(sid) });
    if (event === "camera") {
      const d = data as { target?: string; battle?: string; rect?: CameraRect };
      if (!d?.rect) return;
      const cur = targetRef.current;
      if (d.target ? d.target === cur : cur === `boj:${d.battle}`) setCamRect(d.rect);
    }
  }, [qc, sid]);

  useDisplayChannel(sid, onEvent, setConnected, preview);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") {
        void qc.invalidateQueries({ queryKey: screenQK(sid) });
        void qc.invalidateQueries({ queryKey: battleQK(sid) });
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [qc, sid]);

  // kamera: WS event má přednost, jinak poslední známá z GET /battle či GET screen (mapa)
  const camera = camRect ?? battle.data?.camera ?? screen.data?.camera ?? null;

  return { screen, battle, connected, camera };
}

/** Otevření obrazovky v samostatném okně (případně na vybraném monitoru).
 *  Nikdy nereloaduje už otevřenou obrazovku — prázdným URL se okno jen najde. */
export function openScreenWindow(sid: string, screenRect?: { left: number; top: number; width: number; height: number }) {
  const name = `montelien-obrazovka-${sid}`;
  const features = screenRect
    ? `popup,left=${screenRect.left},top=${screenRect.top},width=${screenRect.width},height=${screenRect.height}`
    : "popup,width=1280,height=720";
  const w = window.open("", name, features);
  if (!w) return null;
  try {
    if (w.location.href === "about:blank") w.location.replace(`/obrazovka/${sid}`);
  } catch { /* about:blank neresolvovatelné — okno už je na své cestě */ }
  return w;
}

/** Sdílený "promítnout na obrazovku" helper pro vstupní body (BattlePage, PageView).
 *  Otevře okno synchronně (popup blocker) jen když žádný displej neposlouchá. */
export async function projectToScreen(
  qc: QueryClient,
  sid: string,
  content: Partial<DisplayContent>,
) {
  const cached = qc.getQueryData<DisplayScreen>(screenQK(sid));
  if (!cached || !cached.connected) openScreenWindow(sid);
  const scr = await get<DisplayScreen>(`/api/display/${sid}`);
  await put(`/api/display/${sid}`, {
    ...EMPTY_CONTENT,
    options: scr.content.options,
    ...content,
  });
  qc.invalidateQueries({ queryKey: screenQK(sid) });
}
