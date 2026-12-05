import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, get, post } from "../../../api";
import { migrateMap, type MapV2 } from "../../boj/model/mapV2";

export type Cell = { x: number; y: number };
export type BasicToken = Cell & { id: string; name: string; color: string };
type Scene = { tokens: BasicToken[]; version: number };
type Operation =
  | ({ op: "add"; name: string; color: string } & Cell)
  | ({ op: "move"; id: string } & Cell)
  | { op: "rename"; id: string; name: string }
  | { op: "remove"; id: string };

export function rulerDistance(a: Cell, b: Cell) {
  const squares = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  return { squares, feet: squares * 5 };
}

export function mapCell(x: number, y: number, step: number, grid: string[]): Cell {
  const row = Math.max(0, Math.min(grid.length - 1, Math.floor(y / step)));
  return { x: Math.max(0, Math.min((grid[row]?.length || 1) - 1, Math.floor(x / step))), y: row };
}

export function nextScene(current: Scene | undefined, incoming: Scene) {
  return current && current.version > incoming.version ? current : incoming;
}

const canRetry = (count: number, error: Error) => !(error instanceof ApiError && error.status === 404) && count < 2;

export function useBasicScene(id: string) {
  const client = useQueryClient();
  const [live, setLive] = useState(false);
  const path = `/api/map/bojove/${encodeURIComponent(id)}/zakladni`;
  const key = ["basic-map-scene", id];
  const query = useQuery({
    queryKey: key, refetchInterval: live ? false : 3000,
    retry: canRetry,
    queryFn: () => get<Scene>(path),
    structuralSharing: (current, incoming) => nextScene(current as Scene | undefined, incoming as Scene),
  });
  const mapQuery = useQuery({
    queryKey: ["basic-map-art", id],
    queryFn: async () => migrateMap(await get<MapV2>(`${path}/mapa`)),
    retry: canRetry,
    refetchInterval: live ? false : 3000,
  });
  const mutation = useMutation({
    mutationFn: (op: Operation) => post<Scene>(path, op),
    onSuccess: scene => client.setQueryData<Scene>(key, current => nextScene(current, scene)),
    onError: () => void client.invalidateQueries({ queryKey: key }),
  });

  useEffect(() => {
    let socket: WebSocket;
    let retry: number | undefined;
    let stopped = false;
    const channel = `basic-map:${id}`;
    const queryKey = ["basic-map-scene", id];
    const mapKey = ["basic-map-art", id];
    const refresh = () => void client.invalidateQueries({ queryKey });
    const refreshMap = () => void client.cancelQueries({ queryKey: mapKey })
      .then(() => client.invalidateQueries({ queryKey: mapKey }));
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${proto}://${location.host}/api/ws`);
      socket.onopen = () => {
        socket.send(JSON.stringify({ op: "sub", channel }));
      };
      socket.onmessage = ({ data }) => {
        try {
          const m = JSON.parse(data);
          if (m.channel !== channel) return;
          if (m.event === "subscribed") {
            setLive(true);
            void client.cancelQueries({ queryKey }).then(refresh);
            refreshMap();
          } else if (m.event === "tokens" || m.event === "grid") {
            if (Number.isInteger(m.data?.version) && Array.isArray(m.data?.tokens)) {
              client.setQueryData<Scene>(queryKey, current => nextScene(current, m.data));
            }
            if (m.event === "grid") refreshMap();
          }
        } catch { /* neplatná zpráva */ }
      };
      socket.onclose = () => {
        if (stopped) return;
        setLive(false);
        retry = window.setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket.close();
    };
  }, [client, id]);
  return { mapQuery, query, mutation };
}
