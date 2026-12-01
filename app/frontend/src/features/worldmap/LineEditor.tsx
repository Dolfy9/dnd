import { useEffect, useState } from "react";
import L from "leaflet";
import type { Border, Point } from "./audit";
import { attachJunction, curveSegment, deleteLine, junctionAt, moveVertexGroup } from "./topology";
import { atlasId } from "./editorId";

export type LineLayer = "hranice" | "cesty" | "reky";
const kinds: Record<LineLayer, [string, string][]> = {
  hranice: [["statni", "Státní hranice"]], cesty: [["cesta", "Cesta"], ["stezka", "Stezka"], ["most", "Most"]],
  reky: [["reka", "Řeka"]],
};
const names = { hranice: "Hranice", cesty: "Cesty a stezky", reky: "Řeky" };
const colors = { hranice: "#f6cb73", cesty: "#f1a35f", reky: "#8ce9f6" };

function nearestSegment(line: Border, point: Point) {
  let best = Infinity, edge = 0, projected = point;
  for (let i = 0; i < line.body.length - 1; i++) {
    const [x,y] = line.body[i], [nx,ny] = line.body[i + 1], dx = nx - x, dy = ny - y;
    if (!dx && !dy) continue;
    const t = Math.max(.02, Math.min(.98, ((point[0] - x) * dx + (point[1] - y) * dy) / (dx*dx + dy*dy)));
    const p: Point = [x+dx*t, y+dy*t];
    const d = (point[0]-p[0])**2 + (point[1]-p[1])**2;
    if (d < best) { best = d; edge = i; projected = p; }
  }
  return { edge, projected };
}

export function insertVertex(line: Border, point: Point): Border {
  const { edge, projected } = nearestSegment(line, point);
  return { ...line, body: [...line.body.slice(0, edge+1), projected, ...line.body.slice(edge+1)] };
}

export default function LineEditor({ map, width, height, data, edit, disabled }:
  { map: L.Map; width: number; height: number; data: Record<LineLayer, Border[]>;
    edit: (key: LineLayer, records: Border[]) => void; disabled: boolean }) {
  const [layer, setLayer] = useState<LineLayer>("hranice"), [selected, select] = useState<number>(), [vertex, selectVertex] = useState<number>();
  const [mode, setMode] = useState<"select" | "draw" | "insert" | "curve">("select"), [pending, setPending] = useState<Point[]>([]);
  const [grouping, setGrouping] = useState(false), [vertices, setVertices] = useState<number[]>([]);
  const [curve, setCurve] = useState<{ line: number; edge: number; base: Border }>();
  const [confirmDelete, setConfirmDelete] = useState<Border>();
  const [join, setJoin] = useState<[number, number]>(), [kind, setKind] = useState("statni");
  const lines = data[layer], line = selected === undefined ? undefined : lines[selected];
  const title = (l: Border, i: number) => l.pozn || `${kinds[layer].find(([k]) => k === l.typ)?.[1] ?? names[layer]} ${i+1}`;
  const endpoint = vertex !== undefined && line ? junctionAt(line, vertex) : undefined;
  const joined = endpoint && line?.[endpoint];
  const activeCurve = mode === "curve" && curve && lines[curve.line] === curve.base ? curve : undefined;
  const changeMode = (value: typeof mode) => {
    setMode(value); setPending([]); setJoin(undefined); setCurve(undefined); setConfirmDelete(undefined);
    setGrouping(false); setVertices([]);
  };
  function changeLayer(key: LineLayer) {
    setLayer(key); select(undefined); selectVertex(undefined); changeMode("select"); setKind(kinds[key][0][0]);
  }
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const color = colors[layer], box = map.getContainer();
    const ll = ([x,y]: Point): L.LatLngTuple => [height-y,x];
    const pt = (p: L.LatLng): Point => [Math.max(0, Math.min(width-1, Math.round(p.lng))), Math.max(0, Math.min(height-1, Math.round(height-p.lat)))];
    const choose = (i: number, v?: number) => {
      if (selected !== i) { setVertices([]); setConfirmDelete(undefined); }
      select(i); selectVertex(v);
    };
    const add = (e: L.LeafletMouseEvent) => {
      if (disabled) return;
      if (activeCurve) {
        edit(layer, lines.map((l,i) => i === activeCurve.line ? curveSegment(l, activeCurve.edge, pt(e.latlng), [width-1,height-1]) : l));
        changeMode("select");
      } else if (mode === "draw") {
        const p = pt(e.latlng);
        setPending(old => old.length && old[old.length - 1].every((v,i) => v === p[i]) ? old : [...old,p]);
      }
    };
    box.classList.toggle("world-stamp-mode", mode === "draw" || !!activeCurve);
    map.on("click", add);
    const preview = activeCurve && L.polyline(activeCurve.base.body.slice(activeCurve.edge, activeCurve.edge + 2).map(ll), {
      color: "#fff", weight: 3, dashArray: "5 5", interactive: false, className: "world-line-curve-preview",
    }).addTo(group);
    const previewCurve = (e: L.LeafletMouseEvent) => {
      if (!activeCurve || !preview || disabled) return;
      const { base, edge } = activeCurve;
      const next = curveSegment(base, edge, pt(e.latlng), [width-1,height-1]);
      preview.setLatLngs(next.body.slice(edge, edge + 2 + next.body.length - base.body.length).map(ll));
    };
    if (preview) map.on("mousemove", previewCurve);
    if (mode === "draw") {
      L.polyline(pending.map(ll), { color, weight: 4, interactive: false }).addTo(group);
      pending.forEach(p => L.circleMarker(ll(p), { radius: 4, color, interactive: false }).addTo(group));
    } else lines.forEach((record,i) => {
      const active = selected === i;
      L.polyline(record.body.map(ll), { color, weight: active ? 4 : 7, opacity: active ? 1 : .23, bubblingMouseEvents: false,
        interactive: !activeCurve }).addTo(group)
        .on("click", (e: L.LeafletMouseEvent) => {
          if (disabled) return;
          choose(i);
          if (mode === "insert") { edit(layer, lines.map((l,k) => k === i ? insertVertex(l, pt(e.latlng)) : l)); setMode("select"); }
          if (mode === "curve") {
            const { edge } = nearestSegment(record, pt(e.latlng));
            setCurve({ line: i, edge, base: record });
          }
        });
      if (!active || mode === "curve") return;
      let prior: Point | undefined;
      record.body.forEach((p,j) => {
        const duplicate = prior?.[0] === p[0] && prior?.[1] === p[1];
        prior = p;
        if (duplicate && j !== record.body.length - 1) return;
        if (record.junctionEnd && duplicate === false && j < record.body.length - 1 &&
          p[0] === record.body[record.body.length - 1][0] && p[1] === record.body[record.body.length - 1][1]) return;
        const key = junctionAt(record,j), linked = key && record[key];
        const marked = grouping ? vertices.includes(j) : j === vertex;
        const marker = L.marker(ll(p), { draggable: !disabled && !join && mode === "select",
          title: linked ? `Uzel ${linked}` : `Vrchol ${j+1}`,
          zIndexOffset: linked || marked ? 1600 : 1400,
          icon: L.divIcon({ className: `world-line-vertex${linked ? " shared" : ""}${marked ? " selected" : ""}`, iconSize: [15,15] }) }).addTo(group);
        marker.on("click", () => {
          if (disabled) return;
          if (join && key && join[0] !== i) {
            edit(layer, attachJunction(lines, join, [i,j], atlasId)); setJoin(undefined);
          }
          if (grouping) setVertices(old => old.includes(j) ? old.filter(k => k !== j) : [...old, j]);
          choose(i,j);
        });
        marker.on("dragend", () => { choose(i,j); edit(layer, moveVertexGroup(lines,i,j,vertices,pt(marker.getLatLng()),[width-1,height-1])); });
      });
    });
    return () => { map.off("click", add); map.off("mousemove", previewCurve); group.remove(); box.classList.remove("world-stamp-mode"); };
  }, [map, width, height, layer, lines, pending, mode, selected, vertex, join, disabled, edit, grouping, vertices, activeCurve]);

  return <>
    <div className="world-tool-kicker">VEKTOROVÁ GEOMETRIE · VRCHOLY A UZLY</div>
    <label>Typ linie<select value={layer} onChange={e => changeLayer(e.target.value as LineLayer)}>
      {Object.entries(names).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
    <div className="world-asset-filters">
      <button aria-pressed={mode === "select"} onClick={() => changeMode("select")}>Výběr / posun</button>
      <button aria-pressed={mode === "insert"} onClick={() => changeMode("insert")}>Vložit vrchol</button>
      <button aria-pressed={mode === "curve"} onClick={() => changeMode("curve")}>Zakřivit úsek</button>
      <button aria-pressed={mode === "draw"} onClick={() => changeMode("draw")}>Nová linie</button>
    </div>
    {mode === "draw" ? <>
      <label>Styl nové linie<select value={kind} onChange={e => setKind(e.target.value)}>{kinds[layer].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <p>Klepáním do atlasu přidávej vrcholy. V konceptu se linie objeví po dokončení.</p>
      <button className="me-btn sm" disabled={disabled || pending.length < 2} onClick={() => {
        edit(layer,[...lines,{ typ: kind, body: pending, id: atlasId() }]); select(lines.length); setPending([]); setMode("select");
      }}>Dokončit linii · {pending.length} bodů</button>
    </> : <>
      <label>Linie<select value={selected ?? ""} onChange={e => {
        select(e.target.value === "" ? undefined : Number(e.target.value)); selectVertex(undefined);
        setVertices([]); setCurve(undefined); setConfirmDelete(undefined);
      }}>
        <option value="">Vyber linii nebo klikni do mapy</option>
        {lines.map((l,i) => <option key={l.id ?? i} value={i}>{title(l,i)}</option>)}</select></label>
      <p>{join ? "Vyber jinou hranici a klikni na koncový bod, který chceš připojit." :
        mode === "insert" ? "Klikni na úsek linie, kam vložit nový bod." :
        mode === "curve" ? activeCurve ? "Klepni do místa, kterým má procházet střed oblouku." : "Klepni na úsek linie, který chceš zakřivit." :
        grouping ? "Klepnutím vyber vrcholy a pak přetáhni jeden z nich." : "Přetáhni vrchol přímo v atlasu."}</p>
      {line && <section className="world-asset-transform">
        <strong>{title(line, selected!)} · {line.body.length} bodů</strong>
        {vertex !== undefined && line.body[vertex] && <small>Vrchol {vertex+1}: {line.body[vertex].join(", ")}{joined ? ` · uzel ${joined}` : ""}</small>}
        {mode === "select" && <button className="me-btn sm" aria-pressed={grouping} onClick={() => {
          setGrouping(!grouping); setVertices([]); setJoin(undefined);
        }}>Skupinový výběr{grouping && ` · ${vertices.length}`}</button>}
        {mode === "select" && !grouping && layer === "hranice" && endpoint && <button className="me-btn sm" disabled={disabled} onClick={() => setJoin(join ? undefined : [selected!,vertex!])}>{join ? "Zrušit připojení" : "Připojit koncový bod k uzlu"}</button>}
        <button className="me-btn sm" disabled={disabled || mode !== "select" || grouping || vertex === undefined || !!joined || line.body.length < 3} onClick={() => {
          edit(layer,lines.map((l,i) => i === selected ? { ...l, body: l.body.filter((_,j) => j !== vertex) } : l)); selectVertex(undefined);
        }}>Odstranit vrchol</button>
        {confirmDelete === line ? <>
          {layer === "hranice" && <small>Smaže se čára. Obrysy sousedních území zůstanou zachované.</small>}
          <button className="me-btn sm" disabled={disabled} onClick={() => {
            edit(layer, deleteLine(lines, selected!)); select(undefined); selectVertex(undefined); changeMode("select");
          }}>Potvrdit odstranění</button>
          <button className="me-btn sm" onClick={() => setConfirmDelete(undefined)}>Zrušit</button>
        </> : <button className="me-btn sm" disabled={disabled} onClick={() => setConfirmDelete(line)}>Odstranit linii</button>}
      </section>}
    </>}
  </>;
}
