import { useEffect, useRef } from "react";
import L from "leaflet";
import type { Area, Point } from "./audit";

export const terrainTools = [
  ["les", "Les", "#32674d"], ["hory", "Hory", "#837971"],
  ["poust", "Poušť", "#caa06a"], ["ledovec", "Sníh", "#d2e4e6"],
  ["bazin", "Bažina", "#63653b"], ["jezero", "Voda", "#246681"],
  ["pevnina", "Pevnina", "#889360"],
] as const;
export type TerrainType = typeof terrainTools[number][0];
export const isCoast = (type: TerrainType) => type === "jezero" || type === "pevnina";
export const brushOutput = (type: TerrainType, erase: boolean) => !erase ? type :
  type === "jezero" ? "pevnina" : type === "pevnina" ? "jezero" : "louky";

export function brushStamp([x, y]: Point, radius: number, w: number, h: number, typ: string): Area {
  return { typ, stetec: true, body: Array.from({ length: 20 }, (_, i) => {
    const angle = i * Math.PI / 10;
    return [Math.max(0, Math.min(w, x + Math.cos(angle) * radius)), Math.max(0, Math.min(h, y + Math.sin(angle) * radius))];
  }) };
}

export function strokeCenters(from: Point, to: Point, spacing: number): Point[] {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const n = Math.floor(d / spacing);
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) * spacing / d;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}

export function useTerrainBrush(map: L.Map, w: number, h: number, enabled: boolean, type: TerrainType, radius: number, erase: boolean,
  onStroke: (records: Area[], coastal: boolean) => void) {
  const stroke = useRef(onStroke);
  stroke.current = onStroke;
  useEffect(() => {
    if (!enabled) return;
    const container = map.getContainer();
    const group = L.layerGroup().addTo(map);
    const renderer = L.canvas().addTo(map);
    const dragging = map.dragging.enabled();
    const output = brushOutput(type, erase), coastal = isCoast(type);
    const color = terrainTools.find(t => t[0] === output)?.[2] ?? "#87925e";
    const cursor = L.circle([0, 0], { radius, interactive: false, color: "#ffeac0", weight: 1, fillOpacity: 0 });
    let id: number | undefined, last: Point | undefined, batch: Area[] = [];
    const ll = ([x,y]: Point): L.LatLngTuple => [h - y, x];
    const point = (e: PointerEvent): Point => {
      const p = map.mouseEventToLatLng(e);
      return [p.lng, h - p.lat];
    };
    const add = (p: Point) => {
      if (p[0] < 0 || p[0] > w || p[1] < 0 || p[1] > h) return;
      const stamp = brushStamp(p, radius, w, h, output);
      batch.push(stamp);
      L.polygon(stamp.body.map(ll), { color, stroke: false, fillOpacity: .72, interactive: false, renderer }).addTo(group);
    };
    const down = (e: PointerEvent) => {
      if (id !== undefined || e.button !== 0 || (e.target as Element).closest(".leaflet-control, .world-editor, button, a")) return;
      const p = point(e);
      if (p[0] < 0 || p[0] > w || p[1] < 0 || p[1] > h) return;
      e.preventDefault();
      id = e.pointerId; last = p; container.setPointerCapture(id);
      add(p);
    };
    const move = (e: PointerEvent) => {
      const p = point(e);
      if (!map.hasLayer(cursor) && e.pointerType === "mouse") cursor.addTo(map);
      cursor.setLatLng(ll(p));
      if (e.pointerId !== id || !last) return;
      const samples = strokeCenters(last, p, radius * .7);
      samples.forEach(add);
      last = samples[samples.length - 1] ?? last;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (container.hasPointerCapture(id)) container.releasePointerCapture(id);
      if (batch.length && e.type === "pointerup") {
        const finish = point(e);
        if (last && (last[0] !== finish[0] || last[1] !== finish[1])) {
          const samples = strokeCenters(last, finish, radius * .7);
          samples.forEach(add);
          const tail = samples[samples.length - 1] ?? last;
          if (tail[0] !== finish[0] || tail[1] !== finish[1]) add(finish);
        }
        stroke.current(batch, coastal);
      }
      group.clearLayers();
      batch = []; id = undefined; last = undefined;
    };
    const leave = () => cursor.remove();
    map.dragging.disable();
    container.classList.add("world-brush-mode");
    container.addEventListener("pointerdown", down);
    container.addEventListener("pointermove", move);
    container.addEventListener("pointerup", end);
    container.addEventListener("pointercancel", end);
    container.addEventListener("pointerleave", leave);
    return () => {
      if (id !== undefined && container.hasPointerCapture(id)) container.releasePointerCapture(id);
      if (dragging) map.dragging.enable();
      container.classList.remove("world-brush-mode");
      container.removeEventListener("pointerdown", down);
      container.removeEventListener("pointermove", move);
      container.removeEventListener("pointerup", end);
      container.removeEventListener("pointercancel", end);
      container.removeEventListener("pointerleave", leave);
      group.remove(); cursor.remove(); renderer.remove();
    };
  }, [map, w, h, enabled, type, radius, erase]);
}

export default function TerrainPanel({ type, setType, radius, setRadius, erase, setErase, pan, setPan }:
  { type: TerrainType; setType: (type: TerrainType) => void; radius: number; setRadius: (r: number) => void;
    erase: boolean; setErase: (value: boolean) => void; pan: boolean; setPan: (value: boolean) => void }) {
  return <>
    <div className="world-tool-kicker">MALBA RELIÉFU · ŽIVÝ NÁHLED</div>
    <div className="world-asset-filters">
      <button aria-pressed={!erase && !pan} onClick={() => { setPan(false); setErase(false); }}>Malovat</button>
      <button aria-pressed={erase && !pan} onClick={() => { setPan(false); setErase(true); }}>Guma</button>
      <button aria-pressed={pan} onClick={() => setPan(true)}>Posun mapy</button>
    </div>
    <div className="world-terrain-grid">{terrainTools.map(([id, name, color]) => <button type="button" aria-pressed={id === type}
      key={id} onClick={() => { setType(id); setPan(false); }} style={{ "--world-terrain-color": color } as React.CSSProperties}>
      <span />{name}</button>)}</div>
    <label>Poloměr štětce · {radius} px<input type="range" min={6} max={120} step={2} value={radius} onChange={e => setRadius(+e.target.value)} /></label>
    <p>{pan ? "Přetáhni mapu a pak znovu zapni štětec." : erase
      ? "Guma mění biom na louku, vodu na pevninu nebo pevninu na vodu."
      : "Táhni po mapě. Každý tah lze samostatně vrátit."}</p>
  </>;
}
