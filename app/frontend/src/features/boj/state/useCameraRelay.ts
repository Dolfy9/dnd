/* Předání kamery PJ na promítané obrazovky: malý WS odesílající {op:"cam"}.
 * Cíl je právě jeden z { battle } / { map }. */
import { useEffect, useRef } from "react";
import type { CameraRect } from "../components/MapCamera";

export type CameraTarget = { battle?: string; map?: string };

export function useCameraRelay(target: CameraTarget, enabled: boolean) {
  const wsRef = useRef<WebSocket | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const targetRef = useRef(target);
  targetRef.current = target;
  const lastRect = useRef<CameraRect | null>(null);
  const send = (rect: CameraRect) => {
    const ws = wsRef.current;
    const t = targetRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ op: "cam", battle: t.battle || undefined, map: t.map || undefined, rect }));
    }
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  const id = target.battle || target.map || "";
  useEffect(() => {
    if (!enabled || !id) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    // heartbeat: drž "Kamera PJ: živě", dokud tab běží (i bez pohybu kamery)
    const beat = setInterval(() => {
      if (lastRect.current) sendRef.current(lastRect.current);
    }, 4000);
    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      ws.onopen = () => { attempt = 0; wsRef.current = ws; };
      ws.onclose = () => {
        wsRef.current = null;
        if (closed) return;
        attempt++;
        timer = setTimeout(connect, Math.min(10_000, 1000 * 2 ** Math.min(attempt - 1, 4)));
      };
      ws.onerror = () => ws?.close();
    };
    connect();
    return () => { closed = true; clearTimeout(timer); clearInterval(beat); ws?.close(); wsRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, enabled]);

  // schválně bez useCallback/useMemo — hook se volá i mimo React dispatcher (testy)
  return (rect: CameraRect) => {
    lastRect.current = rect;
    sendRef.current(rect);
  };
}
