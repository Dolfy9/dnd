/* Předání kamery PJ na promítané obrazovky: malý WS odesílající {op:"cam"}. */
import { useEffect, useRef } from "react";
import type { CameraRect } from "../components/MapCamera";

export function useCameraRelay(bid: string, enabled: boolean) {
  const wsRef = useRef<WebSocket | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!enabled || !bid) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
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
    return () => { closed = true; clearTimeout(timer); ws?.close(); wsRef.current = null; };
  }, [bid, enabled]);

  // schválně bez useCallback/useMemo — hook se volá i mimo React dispatcher (testy)
  return (rect: CameraRect) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ op: "cam", battle: bid, rect }));
    }
  };
}
