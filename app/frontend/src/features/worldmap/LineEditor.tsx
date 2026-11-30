import { useEffect, useState } from "react";
import L from "leaflet";
import type { Border, Point } from "./audit";
import { attachJunction, junctionAt, moveVertex } from "./topology";
import { atlasId } from "./editorId";

export type LineLayer = "hranice" | "cesty" | "reky";
const kinds: Record<LineLayer, [string, string][]> = {
  hranice: [["statni", "Státní hranice"]], cesty: [["cesta", "Cesta"], ["stezka", "Stezka"], ["most", "Most"]],
  reky: [["reka", "Řeka"]],
};
const names = { hranice: "Hranice", cesty: "Cesty a stezky", reky: "Řeky" };
const colors = { hranice: "#f6cb73", cesty: "#f1a35f", reky: "#8ce9f6" };

export function insertVertex(line: Border, point: Point): Border {
  let best = Infinity, edge = 0, projected = point;
  for (let i = 0; i < line.body.length - 1; i++) {
    const [x,y] = line.body[i], [nx,ny] = line.body[i + 1], dx = nx - x, dy = ny - y;
    if (!dx && !dy) continue;
    const t = Math.max(.02, Math.min(.98, ((point[0] - x) * dx + (point[1] - y) * dy) / (dx*dx + dy*dy)));
    const p: Point = [x+dx*t, y+dy*t];
    const d = (point[0]-p[0])**2 + (point[1]-p[1])**2;
    if (d < best) { best = d; edge = i; projected = p.map(v => Math.round(v * 100) / 100) as Point; }
  }
  return { ...line, body: [...line.body.slice(0, edge+1), projected, ...line.body.slice(edge+1)] };
}

export default function LineEditor({ map, width, height, data, edit, disabled }:
  { map: L.Map; width: number; height: number; data: Record<LineLayer, Border[]>;
    edit: (key: LineLayer, records: Border[]) => void; disabled: boolean }) {
  const [layer, setLayer] = useState<LineLayer>("hranice"), [selected, select] = useState<number>(), [vertex, selectVertex] = useState<number>();
  const [mode, setMode] = useState<"select" | "draw" | "insert">("select"), [pending, setPending] = useState<Point[]>([]);
  const [join, setJoin] = useState<[number, number]>(), [kind, setKind] = useState("statni");
  const lines = data[layer], line = selected === undefined ? undefined : lines[selected];
  const title = (l: Border, i: number) => l.pozn || `${kinds[layer].find(([k]) => k === l.typ)?.[1] ?? names[layer]} ${i+1}`;
  const endpoint = vertex !== undefined && line ? junctionAt(line, vertex) : undefined;
  const joined = endpoint && line?.[endpoint];
  function changeLayer(key: LineLayer) {
    setLayer(key); select(undefined); selectVertex(undefined); setMode("select"); setPending([]); setJoin(undefined); setKind(kinds[key][0][0]);
  }
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const color = colors[layer], box = map.getContainer();
    const ll = ([x,y]: Point): L.LatLngTuple => [height-y,x];
    const pt = (p: L.LatLng): Point => [Math.max(0, Math.min(width-1, Math.round(p.lng))), Math.max(0, Math.min(height-1, Math.round(height-p.lat)))];
    const choose = (i: number, v?: number) => { select(i); selectVertex(v); };
    const add = (e: L.LeafletMouseEvent) => {
      if (mode === "draw" && !disabled) {
        const p = pt(e.latlng);
        setPending(old => old.length && old[old.length - 1].every((v,i) => v === p[i]) ? old : [...old,p]);
      }
    };
    box.classList.toggle("world-stamp-mode", mode === "draw");
    map.on("click", add);
    if (mode === "draw") {
      L.polyline(pending.map(ll), { color, weight: 4, interactive: false }).addTo(group);
      pending.forEach(p => L.circleMarker(ll(p), { radius: 4, color, interactive: false }).addTo(group));
    } else lines.forEach((record,i) => {
      const active = selected === i;
      L.polyline(record.body.map(ll), { color, weight: active ? 4 : 7, opacity: active ? 1 : .23, bubblingMouseEvents: false }).addTo(group)
        .on("click", (e: L.LeafletMouseEvent) => {
          if (disabled) return;
          choose(i);
          if (mode === "insert") { edit(layer, lines.map((l,k) => k === i ? insertVertex(l, pt(e.latlng)) : l)); setMode("select"); }
        });
      if (!active) return;
      let prior: Point | undefined;
      record.body.forEach((p,j) => {
        const duplicate = prior?.[0] === p[0] && prior?.[1] === p[1];
        prior = p;
        if (duplicate && j !== record.body.length - 1) return;
        if (record.junctionEnd && duplicate === false && j < record.body.length - 1 &&
          p[0] === record.body[record.body.length - 1][0] && p[1] === record.body[record.body.length - 1][1]) return;
        const key = junctionAt(record,j), linked = key && record[key];
        const marker = L.marker(ll(p), { draggable: !disabled,
          title: linked ? `Uzel ${linked}` : `Vrchol ${j+1}`,
          zIndexOffset: linked || j === vertex ? 1600 : 1400,
          icon: L.divIcon({ className: `world-line-vertex${linked ? " shared" : ""}${j === vertex ? " selected" : ""}`, iconSize: [12,12] }) }).addTo(group);
        marker.on("click", () => {
          if (disabled) return;
          if (join && key && join[0] !== i) {
            edit(layer, attachJunction(lines, join, [i,j], atlasId)); setJoin(undefined);
          }
          choose(i,j);
        });
        marker.on("dragend", () => { choose(i,j); edit(layer, moveVertex(lines,i,j,pt(marker.getLatLng()))); });
      });
    });
    return () => { map.off("click", add); group.remove(); box.classList.remove("world-stamp-mode"); };
  }, [map, width, height, layer, lines, pending, mode, selected, vertex, join, disabled, edit]);

  return <>
    <div className="world-tool-kicker">VEKTOROVÁ GEOMETRIE · VRCHOLY A UZLY</div>
    <label>Typ linie<select value={layer} onChange={e => changeLayer(e.target.value as LineLayer)}>
      {Object.entries(names).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
    <div className="world-asset-filters">
      <button aria-pressed={mode === "select"} onClick={() => { setMode("select"); setPending([]); }}>Výběr / posun</button>
      <button aria-pressed={mode === "insert"} onClick={() => { setMode("insert"); setPending([]); setJoin(undefined); }}>Vložit vrchol</button>
      <button aria-pressed={mode === "draw"} onClick={() => { setMode("draw"); setPending([]); setJoin(undefined); }}>Nová linie</button>
    </div>
    {mode === "draw" ? <>
      <label>Styl nové linie<select value={kind} onChange={e => setKind(e.target.value)}>{kinds[layer].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <p>Klepáním do atlasu přidávej vrcholy. V konceptu se linie objeví po dokončení.</p>
      <button className="me-btn sm" disabled={disabled || pending.length < 2} onClick={() => {
        edit(layer,[...lines,{ typ: kind, body: pending, id: atlasId() }]); select(lines.length); setPending([]); setMode("select");
      }}>Dokončit linii · {pending.length} bodů</button>
    </> : <>
      <label>Linie<select value={selected ?? ""} onChange={e => { select(e.target.value === "" ? undefined : Number(e.target.value)); selectVertex(undefined); }}>
        <option value="">Vyber linii nebo klikni do mapy</option>
        {lines.map((l,i) => <option key={l.id ?? i} value={i}>{title(l,i)}</option>)}</select></label>
      <p>{join ? "Vyber jinou hranici a klikni na koncový bod, který chceš připojit." :
        mode === "insert" ? "Klikni na úsek linie, kam vložit nový bod." : "Přetáhni vrchol přímo v atlasu."}</p>
      {line && <section className="world-asset-transform">
        <strong>{title(line, selected!)} · {line.body.length} bodů</strong>
        {vertex !== undefined && line.body[vertex] && <small>Vrchol {vertex+1}: {line.body[vertex].join(", ")}{joined ? ` · uzel ${joined}` : ""}</small>}
        {layer === "hranice" && endpoint && <button className="me-btn sm" disabled={disabled} onClick={() => setJoin(join ? undefined : [selected!,vertex!])}>{join ? "Zrušit připojení" : "Připojit koncový bod k uzlu"}</button>}
        <button className="me-btn sm" disabled={disabled || vertex === undefined || !!joined || line.body.length < 3} onClick={() => {
          edit(layer,lines.map((l,i) => i === selected ? { ...l, body: l.body.filter((_,j) => j !== vertex) } : l)); selectVertex(undefined);
        }}>Odstranit vrchol</button>
      </section>}
    </>}
  </>;
}
