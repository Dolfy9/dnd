import { useEffect, useState } from "react";
import L from "leaflet";
import type { Border, Point } from "./audit";
import type { LineLayer } from "./draft";
import type { LineEdit } from "./borderTracks";
import { attachJunction, curveSegment, deleteLine, joinLineEnds, junctionAt, moveVertexGroup, removeVertices, reverseLine, selectVerticesInBox, simplifyLine, snapPoint, splitLine } from "./topology";
import { atlasId } from "./editorId";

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
    edit: (key: LineLayer, records: Border[], kind?: LineEdit) => void; disabled: boolean }) {
  const [layer, setLayer] = useState<LineLayer>("hranice"), [selected, select] = useState<number>(), [vertex, selectVertex] = useState<number>();
  const [mode, setMode] = useState<"select" | "draw" | "insert" | "curve" | "box">("select"), [pending, setPending] = useState<Point[]>([]);
  const [grouping, setGrouping] = useState(false), [vertices, setVertices] = useState<number[]>([]);
  const [curve, setCurve] = useState<{ line: number; edge: number; base: Border }>();
  const [confirmDelete, setConfirmDelete] = useState<Border>();
  const [join, setJoin] = useState<[number, number]>(), [joinEnds, setJoinEnds] = useState<[number, number]>(), [kind, setKind] = useState("statni");
  const lines = data[layer], line = selected === undefined ? undefined : lines[selected];
  const title = (l: Border, i: number) => l.pozn || `${kinds[layer].find(([k]) => k === l.typ)?.[1] ?? names[layer]} ${i+1}`;
  const endpoint = vertex !== undefined && line ? junctionAt(line, vertex) : undefined;
  const joined = endpoint && line?.[endpoint];
  const selectingEnd = joinEnds || join;
  const activeCurve = mode === "curve" && curve && lines[curve.line] === curve.base ? curve : undefined;
  const changeMode = (value: typeof mode) => {
    setMode(value); setPending([]); setJoin(undefined); setCurve(undefined); setConfirmDelete(undefined);
    setGrouping(false); setVertices([]); setJoinEnds(undefined);
  };
  function changeLayer(key: LineLayer) {
    setLayer(key); select(undefined); selectVertex(undefined); changeMode("select"); setKind(kinds[key][0][0]);
  }
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    let releaseWithAlt = false;
    const rememberAlt = (event: MouseEvent) => { releaseWithAlt = event.altKey; };
    document.addEventListener("mouseup", rememberAlt, true);
    const color = colors[layer], container = map.getContainer();
    const ll = ([x,y]: Point): L.LatLngTuple => [height-y,x];
    const pt = (p: L.LatLng): Point => [Math.max(0, Math.min(width-1, Math.round(p.lng))), Math.max(0, Math.min(height-1, Math.round(height-p.lat)))];
    const choose = (i: number, v?: number) => {
      if (selected !== i) { setVertices([]); setConfirmDelete(undefined); }
      select(i); selectVertex(v);
    };
    const add = (e: L.LeafletMouseEvent) => {
      if (disabled) return;
      if (activeCurve) {
        edit(layer, lines.map((l,i) => i === activeCurve.line ? curveSegment(l, activeCurve.edge, pt(e.latlng), [width-1,height-1]) : l), "vertices");
        changeMode("select");
      } else if (mode === "draw") {
        const p = pt(e.latlng);
        setPending(old => old.length && old[old.length - 1].every((v,i) => v === p[i]) ? old : [...old,p]);
      }
    };
    const boxing = !disabled && mode === "box" && !!line;
    const restorePan = boxing && map.dragging.enabled();
    if (restorePan) map.dragging.disable();
    if (boxing) container.classList.add("world-line-box-mode");
    let boxStart: Point | undefined;
    const selectBox = mode === "box" && line ? L.rectangle([[0, 0], [0, 0]], {
      color: "#ffe09e", weight: 1, dashArray: "4 3", fillOpacity: .08, opacity: 0, interactive: false,
    }).addTo(group) : undefined;
    const boxBegin = (e: L.LeafletMouseEvent) => {
      if (!boxing || e.originalEvent.button !== 0) return;
      boxStart = pt(map.containerPointToLatLng(e.containerPoint));
      selectBox?.setBounds(L.latLngBounds(e.latlng, e.latlng)).setStyle({ opacity: 1 });
    };
    const boxMove = (e: L.LeafletMouseEvent) => {
      if (boxStart && selectBox) selectBox.setBounds(L.latLngBounds(ll(boxStart), e.latlng));
    };
    const boxEnd = (e: L.LeafletMouseEvent) => {
      if (!boxStart || !line) return;
      const end = pt(map.containerPointToLatLng(e.containerPoint));
      setVertices(selectVerticesInBox([line], boxStart, end).map(ref => ref.vertex));
      setGrouping(true); selectVertex(undefined); boxStart = undefined; setMode("select");
    };
    container.classList.toggle("world-stamp-mode", mode === "draw" || !!activeCurve);
    map.on("click", add);
    if (mode === "box") {
      map.on("mousedown", boxBegin);
      map.on("mousemove", boxMove);
      map.on("mouseup", boxEnd);
    }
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
      const lineColor = record.typ === "reka" ? colors.reky : record.typ === "stezka" ? "#edc276" : color;
      L.polyline(record.body.map(ll), { color: lineColor, weight: record.sirka ?? (active ? 4 : 7),
        dashArray: record.carkovana ? "8 5" : undefined, opacity: active ? 1 : .23, bubblingMouseEvents: false,
        interactive: !activeCurve && !boxing && !selectingEnd }).addTo(group)
        .on("click", (e: L.LeafletMouseEvent) => {
          if (disabled) return;
          choose(i);
          if (mode === "insert") { edit(layer, lines.map((l,k) => k === i ? insertVertex(l, pt(e.latlng)) : l), "vertices"); setMode("select"); }
          if (mode === "curve") {
            const { edge } = nearestSegment(record, pt(e.latlng));
            setCurve({ line: i, edge, base: record });
          }
        });
      if ((!active && !selectingEnd) || mode === "curve" || mode === "insert") return;
      let prior: Point | undefined;
      record.body.forEach((p,j) => {
        const duplicate = prior?.[0] === p[0] && prior?.[1] === p[1];
        prior = p;
        if (duplicate && j !== record.body.length - 1) return;
        if (record.junctionEnd && duplicate === false && j < record.body.length - 1 &&
          p[0] === record.body[record.body.length - 1][0] && p[1] === record.body[record.body.length - 1][1]) return;
        const key = junctionAt(record,j), linked = key && record[key];
        if (selectingEnd && !key) return;
        const marked = active && (grouping ? vertices.includes(j) : j === vertex);
        const marker = L.marker(ll(p), { draggable: !disabled && !selectingEnd && mode === "select",
          interactive: !selectingEnd || selectingEnd[0] !== i,
          title: linked ? `Uzel ${linked}` : `Vrchol ${j+1}`,
          zIndexOffset: linked || marked ? 1600 : 1400,
          icon: L.divIcon({ className: `world-line-vertex${linked ? " shared" : ""}${marked ? " selected" : ""}`, iconSize: [15,15] }) }).addTo(group);
        marker.on("click", () => {
          if (disabled) return;
          if (joinEnds) {
            if (i === joinEnds[0] || !key) return;
            const next = joinLineEnds(lines, joinEnds, [i, j], atlasId);
            if (next === lines) return;
            edit(layer, next, { join: [joinEnds, [i, j]] });
            setJoinEnds(undefined); select(next.length - 1); selectVertex(undefined); return;
          }
          if (join && key && join[0] !== i) {
            edit(layer, attachJunction(lines, join, [i,j], atlasId), "vertices"); setJoin(undefined);
          }
          if (grouping) setVertices(old => old.includes(j) ? old.filter(k => k !== j) : [...old, j]);
          choose(i,j);
        });
        marker.on("dragstart", () => { releaseWithAlt = false; });
        marker.on("dragend", () => {
          choose(i,j);
          const raw = pt(marker.getLatLng());
          const target = releaseWithAlt ? raw : snapPoint(raw, lines, { line: i, vertex: j }, 8 / map.getZoomScale(map.getZoom(), 0));
          edit(layer, moveVertexGroup(lines,i,j,vertices,target,[width-1,height-1]), "vertices");
        });
      });
    });
    return () => {
      map.off("click", add); map.off("mousedown", boxBegin); map.off("mousemove", boxMove); map.off("mouseup", boxEnd);
      map.off("mousemove", previewCurve); group.remove(); container.classList.remove("world-stamp-mode");
      document.removeEventListener("mouseup", rememberAlt, true);
      if (restorePan) map.dragging.enable();
      if (boxing) container.classList.remove("world-line-box-mode");
    };
  }, [map, width, height, layer, lines, pending, mode, selected, vertex, join, joinEnds, disabled, edit, grouping, vertices, activeCurve]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || disabled || (event.target as Element)?.closest?.("input,textarea,select,[contenteditable],[role=dialog]")) return;
      if (event.key === "Escape") { event.preventDefault(); changeMode("select"); selectVertex(undefined); return; }
      if (!line || mode !== "select") return;
      const key = event.key.toLowerCase(), activeVertices = (grouping ? vertices : vertex === undefined ? [] : [vertex]).filter(i => line.body[i]);
      const reverseSelection = () => {
        edit(layer, lines.map((item,i) => i === selected ? reverseLine(item) : item), "reverse");
        selectVertex(undefined); setVertices([]);
      };
      if (key === "r" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault(); reverseSelection(); return;
      }
      if (key === "s" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault(); edit(layer, lines.map((item,i) => i === selected ? simplifyLine(item) : item), "vertices");
        setVertices([]); selectVertex(undefined); return;
      }
      if (key === "j" && !event.ctrlKey && !event.metaKey && vertex !== undefined && endpoint && !grouping) {
        event.preventDefault(); setJoinEnds(joinEnds ? undefined : [selected!, vertex]); return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "a") {
        event.preventDefault(); setVertices(line.body.map((_, i) => i)); setGrouping(true); return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (!activeVertices.length) return;
        event.preventDefault();
        edit(layer, removeVertices(lines, activeVertices.map(vertex => ({ line: selected!, vertex }))), "vertices");
        setVertices([]); selectVertex(undefined); return;
      }
      if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key) && activeVertices.length) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        const anchor = activeVertices[0], point = line.body[anchor];
        edit(layer, moveVertexGroup(lines, selected!, anchor, activeVertices, [point[0] + dx, point[1] + dy], [width - 1, height - 1]), "vertices");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [disabled, line, lines, layer, selected, vertex, vertices, width, height, edit, mode, grouping, endpoint, joinEnds]);

  return <>
    <div className="world-tool-kicker">VEKTOROVÁ GEOMETRIE · VRCHOLY A UZLY</div>
    <label>Typ linie<select value={layer} onChange={e => changeLayer(e.target.value as LineLayer)}>
      {Object.entries(names).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
    <div className="world-asset-filters">
      <button aria-pressed={mode === "select"} onClick={() => changeMode("select")}>Výběr / posun</button>
      <button aria-pressed={mode === "insert"} onClick={() => changeMode("insert")}>Vložit vrchol</button>
      <button aria-pressed={mode === "curve"} onClick={() => changeMode("curve")}>Zakřivit úsek</button>
      <button aria-pressed={mode === "box"} disabled={!line || disabled} onClick={() => changeMode("box")}>Obdélníkový výběr</button>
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
      <p>{joinEnds ? "Vyber konec jiné linie pro spojení." : join ? "Vyber jinou hranici a klikni na koncový bod, který chceš připojit." :
        mode === "insert" ? "Klikni na úsek linie, kam vložit nový bod." :
        mode === "curve" ? activeCurve ? "Klepni do místa, kterým má procházet střed oblouku." : "Klepni na úsek linie, který chceš zakřivit." :
        mode === "box" ? "Tažením vytvoř výběr vrcholů. Alt při tažení vypne přichycení." :
        grouping ? "Klepnutím vyber vrcholy a pak přetáhni jeden z nich." : "Přetáhni vrchol přímo v atlasu. Alt vypne přichycení."}</p>
      {line && <section className="world-asset-transform">
        <strong>{title(line, selected!)} · {line.body.length} bodů</strong>
        {vertex !== undefined && line.body[vertex] && <small>Vrchol {vertex+1}: {line.body[vertex].join(", ")}{joined ? ` · uzel ${joined}` : ""}</small>}
        <label>Typ linie<select value={line.typ ?? kind} disabled={disabled} onChange={e => edit(layer, lines.map((item,i) => i === selected ? { ...item, typ: e.target.value } : item))}>
          {Object.values(kinds).flat().map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Tloušťka<input className="inp" type="number" min="1" max="20" step=".5" value={line.sirka ?? 4} disabled={disabled}
          onChange={e => edit(layer, lines.map((item,i) => i === selected ? { ...item, sirka: Math.max(1, Math.min(20, Number(e.target.value) || 1)) } : item))} /></label>
        <label><input type="checkbox" checked={!!line.carkovana} disabled={disabled}
          onChange={e => edit(layer, lines.map((item,i) => i === selected ? { ...item, carkovana: e.target.checked } : item))} /> Čárkovaná</label>
        {mode === "select" && <button className="me-btn sm" aria-pressed={grouping} onClick={() => {
          setGrouping(!grouping); setVertices([]); setJoin(undefined);
        }}>Skupinový výběr{grouping && ` · ${vertices.length}`}</button>}
        {mode === "select" && !grouping && layer === "hranice" && endpoint && <button className="me-btn sm" disabled={disabled} onClick={() => setJoin(join ? undefined : [selected!,vertex!])}>{join ? "Zrušit připojení" : "Připojit koncový bod k uzlu"}</button>}
        {mode === "select" && !grouping && endpoint && <button className="me-btn sm" disabled={disabled} onClick={() => setJoinEnds(joinEnds ? undefined : [selected!, vertex!])}>{joinEnds ? "Zrušit spojení" : "Spojit s jinou linií"}</button>}
        {mode === "select" && <div className="flex flex-wrap gap-1">
          <button className="me-btn sm" disabled={disabled || !vertices.length} onClick={() => { edit(layer, removeVertices(lines, vertices.map(vertex => ({ line: selected!, vertex }))), "vertices"); setVertices([]); }}>Odstranit výběr</button>
          <button className="me-btn sm" disabled={disabled || line.body.length < 3} onClick={() => {
            edit(layer, lines.map((item,i) => i === selected ? simplifyLine(item) : item), "vertices"); setVertices([]); selectVertex(undefined);
          }}>Zjednodušit</button>
          <button className="me-btn sm" disabled={disabled} onClick={() => {
            edit(layer, lines.map((item,i) => i === selected ? reverseLine(item) : item), "reverse"); setVertices([]); selectVertex(undefined);
          }}>Obrátit směr</button>
          <button className="me-btn sm" disabled={disabled || vertex === undefined || !!endpoint} onClick={() => {
            edit(layer, splitLine(lines, selected!, vertex!, atlasId), { split: [selected!, vertex!] }); select(undefined); selectVertex(undefined);
          }}>Rozdělit v bodě</button>
        </div>}
        <button className="me-btn sm" disabled={disabled || mode !== "select" || grouping || vertex === undefined || !!joined || line.body.length < 3} onClick={() => {
          edit(layer, removeVertices(lines, [{ line: selected!, vertex: vertex! }]), "vertices"); selectVertex(undefined);
        }}>Odstranit vrchol</button>
        {confirmDelete === line ? <>
          {layer === "hranice" && <small>Smaže se čára. Obrysy sousedních území zůstanou zachované.</small>}
          <button className="me-btn sm" disabled={disabled} onClick={() => {
            edit(layer, deleteLine(lines, selected!)); select(undefined); selectVertex(undefined); changeMode("select");
          }}>Potvrdit odstranění</button>
          <button className="me-btn sm" onClick={() => setConfirmDelete(undefined)}>Zrušit</button>
        </> : <button className="me-btn sm" disabled={disabled} onClick={() => setConfirmDelete(line)}>Odstranit linii</button>}
        <small className="world-line-shortcuts">Ctrl+A výběr · Del smazat · Esc zrušit · šipky posun · Shift+šipka 10 px · Alt bez přichycení · R obrátit · S zjednodušit · J spojit</small>
      </section>}
    </>}
  </>;
}
