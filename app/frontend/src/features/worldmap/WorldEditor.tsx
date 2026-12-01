import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import L from "leaflet";
import { ClipboardCheck, Command, Images, Layers3, LocateFixed, MapPin, Paintbrush, Pentagon, Redo2, Route, Save, Undo2, X } from "lucide-react";
import { get, put } from "../../api";
import { CommandPalette, EditorDialog, ToolRail } from "../mapeditor/components/EditorChrome";
import type { EditorTool } from "../mapeditor/components/EditorChrome";
import "../mapeditor/editor.css";
import "../mapeditor/editorPro.css";
import { correctionTarget, createWorldAudit, samePoint, validateTerritoryContours } from "./audit";
import type { Border, Correction, Point, WorldGeometry, WorldSymbol } from "./audit";
import { addStep, applyLineEdit, applyPosition, applyTerritoryRecovery, baseSignature, dirty, emptyDraft, newHistory, persistDraft, redo, restoreDraft, territoryRecoveryIssue, undo } from "./draft";
import { placeArtId, placeIcon } from "./places";
import type { WorldPlace } from "./places";
import AssetsPanel, { atlasAssetMime, defaultArtLayer, symbolLayer } from "./AssetsPanel";
import type { AtlasAsset } from "./AssetsPanel";
import type { GeometryChanges, LineLayer } from "./draft";
import TerrainPanel, { type TerrainType, useTerrainBrush } from "./TerrainBrush";
import LineEditor from "./LineEditor";
import { alignBaseLines, validateLines } from "./topology";
import { matchTerritoryContours } from "./territoryBorders";
import { atlasId } from "./editorId";
import BorderRecoveryPanel from "./BorderRecoveryPanel";
import { connectBorders } from "./borderRecovery";

const tools: EditorTool[] = [
  { id: "assets", icon: <Images size={20} />, nazev: "Ilustrace", key: "I" },
  { id: "layers", icon: <Layers3 size={20} />, nazev: "Vrstvy", key: "V" },
  { id: "terrain", icon: <Paintbrush size={20} />, nazev: "Terén", key: "B" },
  { id: "lines", icon: <Route size={20} />, nazev: "Linie", key: "L" },
  { id: "places", icon: <MapPin size={20} />, nazev: "Místa", key: "M" },
  { id: "territories", icon: <Pentagon size={20} />, nazev: "Území", key: "U" },
  { id: "audit", icon: <ClipboardCheck size={20} />, nazev: "Audit", key: "A" },
  { id: "gaps", icon: <LocateFixed size={20} />, nazev: "Mezery hranic", key: "G" },
];
const groups = [["Ateliér", ["assets", "layers", "terrain", "lines"]], ["Atlas", ["places", "territories"]], ["Kontrola", ["audit", "gaps"]]] as const;
const hints = { assets: "Přidej nebo uprav malovanou ilustraci.", layers: "Uspořádej vrstvy ilustrací.",
  terrain: "Maluj biomy, ostrovy a pobřeží.",
  lines: "Kresli hranice, řeky, cesty a stezky.",
  places: "Vyber značku a přetáhni ji na nové místo.", territories: "Vyber zemi v mapě nebo v seznamu.", audit: "Prohlédni problémy a vyzkoušej návrhy v konceptu.",
  gaps: "Navrhni spojení otevřených hranic a obnov obrysy území." };

export interface WorldEditorBridge {
  canHoverTerritories: boolean;
  selectPlace: (p: WorldPlace) => void;
  selectTerritory: (name: string) => void;
}
type Props = { id: string; map: L.Map; geo: WorldGeometry; places: WorldPlace[]; corrections: Correction[];
  catalog: AtlasAsset[]; preview: (changes?: GeometryChanges & Pick<WorldGeometry, "zeme">, places?: WorldPlace[], showArt?: boolean) => void;
  hitAsset: (x: number, y: number, clientX: number, clientY: number) => number | WorldSymbol | undefined;
  bridge: MutableRefObject<WorldEditorBridge | null>; onClose: (saved: boolean) => void;
  focusMode: boolean; toggleFocus: () => void };
export default function WorldEditor({ id, map, geo, places, corrections, catalog, preview, hitAsset, bridge, focusMode, toggleFocus, onClose }: Props) {
  const [source, setSource] = useState({ places, territories: geo.zeme ?? [], symbols: geo.symboly ?? [], borders: geo.hranice ?? [],
    geometry: { symboly: geo.symboly, vrstvy: geo.vrstvy, oblasti: geo.oblasti, pevnina: geo.pevnina,
      hranice: geo.hranice, cesty: geo.cesty, reky: geo.reky } });
  const key = `world-map-draft:${id}`;
  const [restored] = useState(() => restoreDraft(key, source));
  const [history, setHistory] = useState(() => newHistory(restored.draft));
  const draft = history.current, changed = dirty(draft);
  const previousDraft = useRef(draft);
  const [tab, setTab] = useState("assets");
  const [stamp, setStamp] = useState("");
  const [assetIndex, setAssetIndex] = useState<number>();
  const [generatedAsset, setGeneratedAsset] = useState<WorldSymbol>();
  const [layerId, setLayerId] = useState(defaultArtLayer.id);
  const [terrainType, setTerrainType] = useState<TerrainType>("les");
  const [radius, setRadius] = useState(28), [erase, setErase] = useState(false), [pan, setPan] = useState(false);
  const [selected, setSelected] = useState<number>();
  const [placing, setPlacing] = useState(false);
  const [country, setCountry] = useState<number>();
  const [panel, setPanel] = useState(true);
  const [palette, setPalette] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [localError, setLocalError] = useState(false);
  const [dragging, setDragging] = useState<Point>();
  const h = geo.vyska, w = geo.sirka;
  const toLL = ([x,y]: Point): L.LatLngTuple => [h - y, x];
  const layers = draft.geometry?.vrstvy ?? source.geometry.vrstvy ?? [defaultArtLayer];
  const activeLayer = layers.find(l => l.id === layerId) ?? layers[0] ?? defaultArtLayer;
  const symbols = useMemo(() => (draft.geometry?.symboly ?? source.symbols).map((symbol, i) => {
    const point = draft.symbols[i];
    return point ? { ...symbol, x: point[0], y: point[1] } : symbol;
  }), [draft.geometry?.symboly, draft.symbols, source.symbols]);
  const selectedAsset = assetIndex === undefined ? generatedAsset : symbols[assetIndex];
  const asset = selectedAsset?.skryt ? undefined : selectedAsset;
  const placeList = draft.placeList ?? source.places;
  const displayedPlaces = useMemo(() => placeList.map((p, i) => {
    const point = draft.positions[i];
    return point ? { ...p, ilustraceId: placeArtId(p), x: point[0], y: point[1] } : p;
  }), [placeList, draft.positions]);
  const original = selected === undefined ? undefined : placeList[selected];
  const selectedPoint: Point | undefined = original && (dragging ?? draft.positions[selected!] ?? [original.x, original.y]);
  const borders = draft.geometry?.hranice ?? source.borders;
  const coast = draft.geometry?.pevnina ?? source.geometry.pevnina;
  const recoveryIssue = territoryRecoveryIssue(draft, coast);
  const territories = draft.territoryContours ?? source.territories;
  const territory = country === undefined ? undefined : territories[country];
  const contourMatches = useMemo(() => matchTerritoryContours(source.territories, source.borders), [source.territories, source.borders]);
  const audit = useMemo(() => tab === "audit" ? createWorldAudit({
    ...geo, ...draft.geometry, zeme: territories,
  }, id === "montelien") : null, [geo, id, tab, draft.geometry, territories]);
  const findings = useMemo(() => audit?.(displayedPlaces) ?? [], [audit, displayedPlaces]);
  const lineData = { hranice: borders, cesty: draft.geometry?.cesty ?? source.geometry.cesty ?? [],
    reky: draft.geometry?.reky ?? source.geometry.reky ?? [] };
  const editLine = useCallback((key: LineLayer, records: Border[]) => {
    setHistory(old => addStep(old, applyLineEdit(old.current, source, key, records, contourMatches)));
  }, [source, contourMatches]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => preview({ ...source.geometry, ...draft.geometry, symboly: symbols, hranice: borders, zeme: territories }, displayedPlaces, tab === "assets" || tab === "layers"));
    return () => cancelAnimationFrame(frame);
  }, [preview, source.geometry, draft.geometry, symbols, borders, territories, displayedPlaces, tab]);
  useEffect(() => () => preview(), [preview]);
  useTerrainBrush(map, w, h, tab === "terrain" && !saving && !pan, terrainType, radius, erase, (strokes, coastal) => {
    const key = coastal ? "pevnina" : "oblasti";
    setHistory(old => addStep(old, { ...old.current, geometry: { ...old.current.geometry,
      [key]: [...(old.current.geometry?.[key] ?? source.geometry[key] ?? []), ...strokes] } }));
  });

  function updateSymbols(next: WorldSymbol[]) {
    setHistory(old => addStep(old, { ...old.current, symbols: {}, geometry: { ...old.current.geometry, symboly: next } }));
  }
  const editAsset = (patch: Partial<WorldSymbol>) => {
    if (!asset || layers.find(l => l.id === symbolLayer(asset))?.zamcena) return;
    if (assetIndex === undefined) {
      updateSymbols([...symbols, { ...asset, ...patch, id: atlasId() }]);
      setAssetIndex(symbols.length);
      setGeneratedAsset(undefined);
      return;
    }
    updateSymbols(symbols.map((symbol, i) => i === assetIndex ? { ...symbol, id: symbol.id ?? atlasId(), ...patch } : symbol));
  };
  const removeAsset = () => {
    if (!asset || layers.find(l => l.id === symbolLayer(asset))?.zamcena) return;
    if (asset.puvodniSprite) editAsset({ skryt: true });
    else updateSymbols(symbols.filter((_, i) => i !== assetIndex));
    setAssetIndex(undefined);
    setGeneratedAsset(undefined);
  };
  useEffect(() => {
    if (tab !== "assets" || saving) return;
    const container = map.getContainer();
    container.classList.add("world-asset-mode");
    const group = L.layerGroup().addTo(map);
    const place = (type: string, ll: L.LatLng) => {
      if (!catalog.some(item => item.id === type) || activeLayer.zamcena || !activeLayer.viditelna) return;
      const x = Math.round(ll.lng), y = Math.round(h - ll.lat);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      updateSymbols([...symbols, { id: atlasId(), typ: type, x, y, vrstva: activeLayer.id }]);
      setAssetIndex(symbols.length); setGeneratedAsset(undefined); setStamp(""); setPanel(true);
    };
    const click = (e: L.LeafletMouseEvent) => {
      if (stamp) { place(stamp, e.latlng); return; }
      const hit = hitAsset(e.latlng.lng, h - e.latlng.lat, e.originalEvent.clientX, e.originalEvent.clientY);
      if (hit === undefined) return;
      setAssetIndex(typeof hit === "number" ? hit : undefined);
      setGeneratedAsset(typeof hit === "number" ? undefined : hit);
      setPanel(true);
    };
    const dragover = (e: DragEvent) => { if (e.dataTransfer?.types.includes(atlasAssetMime)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const id = e.dataTransfer?.getData(atlasAssetMime);
      if (id) { e.preventDefault(); place(id, map.mouseEventToLatLng(e)); }
    };
    map.on("click", click);
    container.addEventListener("dragover", dragover);
    container.addEventListener("drop", drop);
    container.classList.toggle("world-stamp-mode", !!stamp);
    const layer = asset && layers.find(l => l.id === symbolLayer(asset));
    if (!stamp && asset && layer?.viditelna !== false) {
      const marker = L.marker(toLL([asset.x, asset.y]), { title: "Přesunout ilustraci", draggable: !layer?.zamcena,
        icon: L.divIcon({ className: "world-pin world-proposal world-asset-handle", iconSize: [22, 22], html: "✥" }), zIndexOffset: 1400 }).addTo(group);
      marker.on("dragend", () => {
        const ll = marker.getLatLng();
        editAsset({ x: Math.max(0, Math.min(w - 1, Math.round(ll.lng))), y: Math.max(0, Math.min(h - 1, Math.round(h - ll.lat))) });
      });
    }
    return () => {
      group.remove(); map.off("click", click);
      container.removeEventListener("dragover", dragover); container.removeEventListener("drop", drop);
      container.classList.remove("world-stamp-mode", "world-asset-mode");
    };
  }, [tab, map, h, w, stamp, asset, assetIndex, symbols, layers, activeLayer, catalog, saving, hitAsset]);
  useEffect(() => {
    if (tab !== "places" || !placing || saving) return;
    const box = map.getContainer();
    const add = (e: L.LeafletMouseEvent) => {
      const x = Math.round(e.latlng.lng), y = Math.round(h - e.latlng.lat);
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      setHistory(old => addStep(old, { ...old.current, placeList: [...(old.current.placeList ?? source.places),
        { nazev: "Nové místo", typ: "misto", jistota: "odhad", x, y, ilustraceId: atlasId() }] }));
      setSelected(placeList.length); setPlacing(false); setDragging(undefined); setPanel(true);
    };
    box.classList.add("world-stamp-mode"); map.on("click", add);
    return () => { map.off("click", add); box.classList.remove("world-stamp-mode"); };
  }, [map, tab, placing, saving, h, w, source.places, placeList.length]);

  function updatePlace(patch: Partial<WorldPlace>) {
    setHistory(old => addStep(old, { ...old.current, placeList: (old.current.placeList ?? source.places).map((p, i) =>
      i === selected ? { ...p, ilustraceId: placeArtId(p), ...patch } : p) }));
  }

  useEffect(() => {
    try {
      persistDraft(key, source, draft, previousDraft.current);
      previousDraft.current = draft;
      setLocalError(false);
    } catch { setLocalError(true); }
  }, [key, source, draft]);

  function selectPlace(index: number, focus = false) {
    const p = placeList[index];
    if (!p) return;
    setDragging(undefined);
    setSelected(index);
    setCountry(undefined);
    setTab("places");
    setPanel(true);
    if (focus) map.panTo(toLL(draft.positions[index] ?? [p.x, p.y]), { animate: false });
  }
  useEffect(() => {
    bridge.current = {
      canHoverTerritories: !placing && !saving && (tab === "territories" || tab === "lines" || tab === "places" || tab === "audit" || tab === "gaps"),
      selectPlace(p) {
        if (tab !== "places" && tab !== "audit" && tab !== "territories") return;
        const index = displayedPlaces.findIndex(q => q.nazev === p.nazev && q.x === p.x && q.y === p.y && q.typ === p.typ);
        if (index !== -1) selectPlace(index);
      },
      selectTerritory(name) {
        if (placing || tab !== "places" && tab !== "audit" && tab !== "territories") return;
        const i = territories.findIndex(z => z.nazev === name);
        if (i >= 0) {
          setTab("territories"); setSelected(undefined); setCountry(i); setPanel(true);
        }
      },
    };
    return () => { bridge.current = null; };
  });

  function move(index: number, p: Point) {
    const from = placeList[index];
    if (!from || !Number.isFinite(p[0] + p[1])) return;
    const bounded: Point = [Math.min(w - 1, Math.max(0, Math.round(p[0]))), Math.min(h - 1, Math.max(0, Math.round(p[1])))];
    setHistory(old => addStep(old, applyPosition(old.current, index, [from.x, from.y], bounded)));
  }
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const indices = new Set(Object.keys(draft.positions).map(Number));
    if (selected !== undefined && tab === "places") indices.add(selected);
    for (const i of indices) {
      const p = placeList[i];
      if (!p) continue;
      const initial = toLL([p.x, p.y]);
      const proposed = toLL(draft.positions[i] ?? [p.x, p.y]);
      const active = selected === i && tab === "places" && !saving;
      const line = L.polyline([initial, proposed], { color: "#fff0af", dashArray: "5 5", weight: 2.5, interactive: false }).addTo(group);
      const ghost = L.circleMarker(initial, { radius: 13, color: "#f5d79b", fill: false, dashArray: "3 3", interactive: false }).addTo(group);
      ghost.setStyle({ opacity: draft.positions[i] ? 1 : 0 });
      const marker = L.marker(proposed, {
        title: active ? `Přetáhnout: ${p.nazev}` : p.nazev, icon: placeIcon(p, "world-proposal"),
        draggable: active, zIndexOffset: 1300,
      }).addTo(group);
      if (!active) marker.on("click", () => selectPlace(i));
      marker.on("drag", () => {
        const ll = marker.getLatLng();
        setDragging([Math.round(ll.lng), Math.round(h - ll.lat)]);
        ghost.setStyle({ opacity: 1 }); line.setLatLngs([initial, ll]);
      });
      marker.on("dragend", () => {
        const ll = marker.getLatLng();
        move(i, [ll.lng, h - ll.lat]); setDragging(undefined);
        marker.setLatLng(toLL([Math.min(w - 1, Math.max(0, Math.round(ll.lng))), Math.min(h - 1, Math.max(0, Math.round(h - ll.lat)))]));
      });
    }
    for (const [index, point] of Object.entries(draft.symbols)) {
      const symbol = source.symbols[Number(index)];
      if (!symbol) continue;
      const original = toLL([symbol.x, symbol.y]), proposed = toLL(point);
      L.polyline([original, proposed], { color: "#fff0af", dashArray: "5 5", weight: 2.5, interactive: false }).addTo(group);
      L.circleMarker(original, { radius: 13, color: "#f5d79b", fill: false, dashArray: "3 3", interactive: false }).addTo(group);
      L.circleMarker(proposed, { radius: 10, color: "#89f2e6", fill: false, interactive: false }).addTo(group);
    }
    return () => { group.remove(); };
  // Výběr, konec tažení a historie mění vrstvy; průběžná aktualizace panelu ne.
  }, [map, tab, selected, draft.positions, draft.symbols, placeList, source.symbols, h, w, saving]);

  async function save() {
    if (!changed || saving) return;
    if (recoveryIssue) return;
    setSaving(true); setError("");
    const url = `?mapa=${encodeURIComponent(id)}`;
    try {
      const latest = await get<{ mista_raw: WorldPlace[]; svet: WorldGeometry }>(`/api/map/data${url}`);
      const moved = !!Object.keys(draft.positions).length || !!draft.placeList;
      const movedSymbols = !!Object.keys(draft.symbols).length;
      const geometry = { ...draft.geometry, ...(movedSymbols ? { symboly: symbols } : {}) };
      const editedTerritories = !!Object.keys(draft.notes).length || territories !== source.territories;
      if (((moved || draft.rebuiltFrom) && baseSignature(latest.mista_raw) !== baseSignature(source.places)) ||
          (draft.rebuiltFrom && baseSignature(latest.svet.pevnina ?? []) !== baseSignature(source.geometry.pevnina ?? [])) ||
          Object.keys(geometry).some(k => {
            const key = k as keyof GeometryChanges;
            return baseSignature(latest.svet[key] ?? []) !== baseSignature(source.geometry[key] ?? []);
          }) ||
          (editedTerritories && baseSignature(latest.svet.zeme ?? []) !== baseSignature(source.territories))) {
        throw new Error("Mapa se mezitím změnila. Zkontroluj koncept v aktuální verzi před uložením.");
      }
      const issue = (geometry.hranice ? validateLines(borders, alignBaseLines(borders, source.borders), true) : undefined)
        ?? (geometry.cesty && validateLines(geometry.cesty, alignBaseLines(geometry.cesty, source.geometry.cesty ?? []), false))
        ?? (geometry.reky && validateLines(geometry.reky, alignBaseLines(geometry.reky, source.geometry.reky ?? []), false))
        ?? (territories !== source.territories ? validateTerritoryContours(territories, source.territories) : undefined);
      if (issue) throw new Error(issue);
      if (moved) {
        const updated = displayedPlaces;
        if (updated.some(p => !p.nazev.trim())) throw new Error("Každé místo musí mít název.");
        await put("/api/map/soubor", { mapa: id, soubor: "mista.json", obsah: JSON.stringify({ mista: updated }) });
        setSource(s => ({ ...s, places: updated }));
        setSaved(true);
        setHistory(previous => newHistory({ ...previous.current, positions: {}, placeList: undefined }));
      }
      if (editedTerritories || Object.keys(geometry).length) {
        const updated = territories.map((z, i) => i in draft.notes ? { ...z, pozn: draft.notes[i] } : z);
        await put("/api/map/soubor", { mapa: id, soubor: "svet.json",
          obsah: JSON.stringify({ ...geometry, ...(editedTerritories ? { zeme: updated } : {}) }) });
        setSource(s => ({ ...s, territories: updated, borders, symbols: geometry.symboly ?? s.symbols, geometry: { ...s.geometry, ...geometry, hranice: borders } }));
        setSaved(true);
        setHistory(newHistory(emptyDraft()));
      }
    } catch (e) { setError(String(e instanceof Error ? e.message : e)); }
    finally { setSaving(false); }
  }

  const pickTab = (value: string) => { setPanel(true); setTab(value); if (value !== "places") setPlacing(false); };
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || saving || palette || discard) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); setPalette(true); return; }
      if ((e.target as Element)?.closest?.("input,textarea,select,[contenteditable]")) return;
      if (e.ctrlKey || e.metaKey) {
        if (k === "s") { e.preventDefault(); void save(); }
        if (k === "z" || k === "y") { e.preventDefault(); setHistory(k === "y" || e.shiftKey ? redo : undo); }
      } else if (!e.altKey) {
        const tool = tools.find(t => t.key.toLowerCase() === k);
        if (tool) { e.preventDefault(); pickTab(tool.id); }
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return <div className="world-editor" data-editor-shortcuts>
    <header className="me-ed-head world-editor-head">
      <strong>Editor atlasu</strong>
      <span className={`me-savestate ${changed ? "dirty" : ""}`} role="status">
        {saving ? "Ukládám…" : localError ? "Koncept nelze uložit v prohlížeči" : changed ? "Místní koncept" : saved ? "Uloženo" : ""}
      </span>
      <div className="me-sp" />
      <button className="me-btn sm" aria-pressed={focusMode} onClick={toggleFocus}>Jen mapa</button>
      <button className="me-btn sm" aria-label="Zpět" title="Zpět (Ctrl+Z)" disabled={saving || !history.past.length} onClick={() => setHistory(undo)}><Undo2 size={15} /></button>
      <button className="me-btn sm" aria-label="Znovu" title="Znovu (Ctrl+Y)" disabled={saving || !history.future.length} onClick={() => setHistory(redo)}><Redo2 size={15} /></button>
      <button className="me-btn sm world-command" aria-label="Rychlé příkazy" title="Rychlé příkazy (Ctrl+K)" onClick={() => setPalette(true)}><Command size={15} /></button>
      <button className="me-btn sm primary" disabled={!changed || saving || !!recoveryIssue} onClick={() => void save()}><Save size={15} /> Uložit</button>
      <button className="me-btn sm" aria-label="Zavřít editor" disabled={saving} onClick={() => onClose(saved)}><X size={16} /></button>
    </header>
    <div className="world-editor-rail"><ToolRail tools={tools} active={panel ? tab : ""} groups={groups} hints={hints} onPick={pickTab} /></div>
    {(error || recoveryIssue || restored.stale > 0) && <p className="world-editor-error" role="alert">
      {recoveryIssue || error || `Změny neobnovené z konceptu: ${restored.stale}. Podkladová mapa se změnila nebo koncept pochází ze starší verze editoru.`}</p>}
    {panel && <aside className="world-editor-panel" aria-label="Panel editoru atlasu">
      <header><h2>{tools.find(t => t.id === tab)?.nazev}</h2><button className="me-btn sm" aria-label="Skrýt panel" onClick={() => setPanel(false)}><X size={15} /></button></header>
      <div className="world-editor-panel-body">
        {(tab === "assets" || tab === "layers") && <AssetsPanel catalog={catalog} active={stamp} select={setStamp} selected={asset} edit={editAsset}
          remove={removeAsset}
          layers={layers} layerId={activeLayer.id} chooseLayer={setLayerId} setLayers={value =>
            setHistory(old => addStep(old, { ...old.current, geometry: { ...old.current.geometry, vrstvy: value } }))}
          disabled={saving} mode={tab} />}
        {tab === "terrain" && <TerrainPanel type={terrainType} setType={setTerrainType} radius={radius} setRadius={setRadius}
          erase={erase} setErase={setErase} pan={pan} setPan={setPan} />}
        {tab === "lines" && <LineEditor map={map} width={w} height={h} data={lineData} edit={editLine} disabled={saving} />}
        {tab === "gaps" && <BorderRecoveryPanel map={map} height={h} borders={borders}
          coasts={coast} territories={territories} places={displayedPlaces} disabled={saving}
          accept={proposals => {
            const next = connectBorders(borders, proposals, atlasId);
            const issue = validateLines(next, alignBaseLines(next, borders), true);
            if (issue) { setError(issue); return; }
            setError(""); editLine("hranice", next);
          }}
          apply={zones => {
            const issue = validateTerritoryContours(zones, territories);
            if (issue) { setError(issue); return; }
            setError("");
            setHistory(old => addStep(old, applyTerritoryRecovery(old.current, borders, zones, coast)));
          }} />}
        {tab === "places" && <>
          <div className="world-tool-kicker">BODY ZÁJMU · MAPOVÉ POPISKY</div>
          <button className="me-btn sm" aria-pressed={placing} disabled={saving} onClick={() => setPlacing(!placing)}>
            <MapPin size={14} />{placing ? "Zrušit umístění" : "Umístit nové místo"}</button>
          {placing && <p>Klikni nebo klepni na požadované místo v mapě.</p>}
          <label>Místo<select aria-label="Vybrat místo" value={selected ?? ""} disabled={saving} onChange={e => selectPlace(Number(e.target.value), true)}>
            <option value="" disabled>Vyber místo…</option>
            {placeList.map((p, i) => <option key={i} value={i}>{p.nazev} · {p.x}, {p.y}</option>)}
          </select></label>
          {original && selectedPoint ? <>
            <label>Název místa<input className="inp" value={original.nazev} disabled={saving} onChange={e => updatePlace({ nazev: e.target.value })} /></label>
            <label>Typ místa<select value={original.typ} disabled={saving} onChange={e => updatePlace({ typ: e.target.value })}>
              {[...new Set([original.typ, "misto", "mesto", "sidlo", "more", "zeme"])].map(t => <option key={t} value={t}>{({ misto: "Památka", mesto: "Město", sidlo: "Osada", more: "Vodní místo", zeme: "Území" } as Record<string,string>)[t] ?? t}</option>)}
            </select></label>
            <label>Text popisku<input className="inp" placeholder={original.nazev} value={original.popisek?.text ?? ""} disabled={saving}
              onChange={e => updatePlace({ popisek: { ...original.popisek, text: e.target.value } })} /></label>
            <label><input type="checkbox" checked={!!original.popisek?.skryt} disabled={saving} onChange={e =>
              updatePlace({ popisek: { ...original.popisek, skryt: e.target.checked } })} /> Skrýt popisek</label>
            <div className="world-position"><strong>Původní</strong><span>{original.x}, {original.y}</span></div>
            <div className="world-position"><strong>Návrh</strong><span>{selectedPoint.join(", ")}</span></div>
            <p>Přetáhni zvýrazněnou značku na mapě. Přerušovaná čára spojuje původní a navrženou polohu.</p>
            <button className="me-btn sm" disabled={saving || !draft.positions[selected!]} onClick={() => move(selected!, [original.x, original.y])}>Vrátit původní polohu</button>
          </> : <p>Vyber bod ze seznamu nebo klikni na značku v mapě.</p>}
        </>}
        {tab === "territories" && <>
          <label>Území<select aria-label="Vybrat území" disabled={saving} value={country ?? ""} onChange={e => {
            const i = Number(e.target.value); setCountry(i);
            const pts = territories[i]?.body?.flat().map(toLL);
            if (pts?.length) map.fitBounds(L.latLngBounds(pts), { padding: [35, 35] });
          }}>
            <option value="" disabled>Vyber území…</option>
            {territories.map((z, i) => <option key={i} value={i}>{z.nazev}</option>)}
          </select></label>
          {territory ? <>
            <p>{territory.body?.length ?? 0} prstenců · {territory._uzemi === "navrh" ? "Návrh hranic" : "Vrstva atlasu"}</p>
            <button className="me-btn sm" onClick={() => pickTab("lines")}>Upravit vrcholy hranic</button>
            <label>Poznámka k území<textarea key={country} rows={4} disabled={saving} value={draft.notes[country!] ?? territory.pozn ?? ""}
              onChange={e => { const value = e.target.value; setHistory(prev => {
                const notes = { ...prev.current.notes };
                if (value === (territory.pozn || "")) delete notes[country!]; else notes[country!] = value;
                return addStep(prev, { ...prev.current, notes });
              }); }} /></label>
          </> : <p>Vyber území ze seznamu nebo klikni na pevninu.</p>}
        </>}
        {tab === "audit" && <>
          <p>{audit ? `${findings.length} z ${placeList.length} míst vyžaduje kontrolu.` : "Tato mapa nemá ověřitelnou vrstvu pevniny."} Návrh upraví jen místní koncept.</p>
          <ol className="world-audit-list">
            {findings.map(f => {
              const p = placeList[f.index];
              const [x, y] = draft.positions[f.index] ?? [p.x, p.y];
              return <li key={f.index}>
                <b>{p.nazev}</b><small>{x}, {y} · {f.issues.join(" · ")}</small>
                {f.expected && <small>{f.actual.join(", ") || "Bez území"} → {f.expected}</small>}
                <div>
                  <button className="me-btn sm" title="Zobrazit místo" aria-label={`Zobrazit: ${p.nazev}`} onClick={() => map.panTo(toLL([x, y]))}><LocateFixed size={14} /></button>
                  {f.proposal && <button className="me-btn sm" disabled={saving} onClick={() => { move(f.index, f.proposal!); selectPlace(f.index, true); }}>
                    Použít návrh · {f.proposal.join(", ")}
                  </button>}
                </div>
              </li>;
            })}
          </ol>
          {!!corrections.length && <details className="world-audit-applied" open>
            <summary>Schválené přesuny ({corrections.length})</summary>
            <p>Vrácení zapíše původní polohu jen do konceptu. Uložený atlas změní až tlačítko Uložit.</p>
            <ol className="world-audit-list">
              {corrections.map((entry, i) => {
                const places = entry.vrstva === "mista", key = places ? "positions" : "symbols";
                const records = places ? placeList : draft.geometry?.symboly ?? source.symbols;
                const applied = correctionTarget(entry, records, entry.nova);
                const reverted = applied < 0 ? correctionTarget(entry, records, entry.puvodni) : -1;
                const proposed = applied >= 0 ? draft[key][applied] : undefined;
                const locked = !places && applied >= 0 && layers.some(layer => layer.id === symbolLayer(records[applied]) && layer.zamcena);
                const status = proposed ? (samePoint(proposed, entry.puvodni) ? "Vráceno v konceptu" : "Jiný návrh v konceptu")
                  : applied >= 0 ? "Použito" : reverted >= 0 ? "Původní poloha" : "Poloha se mezitím změnila";
                return <li key={i}>
                  <b>{entry.nazev}</b>
                  <small>{places ? "Místo" : "Ilustrace"} · {status}</small>
                  <small>{entry.puvodni.join(", ")} → {entry.nova.join(", ")} · {entry.vzdalenost.toLocaleString("cs")} px</small>
                  <small>{entry.duvod}</small>
                  {applied >= 0 && <div>
                    <button className="me-btn sm" aria-label={`Zobrazit: ${entry.nazev}`} onClick={() => map.panTo(toLL(proposed ?? entry.nova))}><LocateFixed size={14} /></button>
                    <button className="me-btn sm" disabled={saving || !!proposed || locked} title={locked ? "Vrstva ilustrace je zamčená" : undefined} onClick={() => {
                      if (places || !draft.geometry?.symboly) {
                        setHistory(old => addStep(old, applyPosition(old.current, applied, entry.nova, entry.puvodni, key)));
                      } else {
                        updateSymbols(symbols.map((symbol, i) => i === applied ? { ...symbol, x: entry.puvodni[0], y: entry.puvodni[1] } : symbol));
                      }
                      map.panTo(toLL(entry.puvodni), { animate: false });
                    }}>Vrátit přesun</button>
                  </div>}
                </li>;
              })}
            </ol>
          </details>}
        </>}
        {changed && <button className="me-btn sm ghost world-editor-discard" disabled={saving} onClick={() => setDiscard(true)}>Zahodit místní koncept</button>}
      </div>
    </aside>}
    {palette && <CommandPalette onClose={() => setPalette(false)} commands={[
      ...tools.map(t => ({ id: t.id, label: t.nazev, icon: t.icon, group: "Atlas", run: () => pickTab(t.id) })),
      ...(changed ? [{ id: "save", label: "Uložit atlas", icon: <Save size={17} />, group: "Atlas", run: () => void save() }] : []),
    ]} />}
    {discard && <EditorDialog title="Zahodit místní koncept?" onClose={() => setDiscard(false)}>
      <p className="me-dialog-intro">Uložené souřadnice a území se nezmění.</p>
      <footer><button className="me-btn danger" onClick={() => { setHistory(newHistory()); setDiscard(false); }}>Zahodit koncept</button></footer>
    </EditorDialog>}
  </div>;
}
