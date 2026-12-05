import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Maximize, Minimize, Plus, Ruler } from "lucide-react";
import { ApiError } from "../../../api";
import { PX, setManifests } from "../../boj/components/MapV2Layers";
import { BasicTokenCoin } from "../../boj/components/TokenCoin";
import { useAssetManifest, useTextureManifest } from "../assets/manifest";
import { mapCell, placeBasicToken, rulerDistance, useBasicScene, type BasicToken, type Cell } from "../state/basicMap";
import { EditorDialog } from "./EditorChrome";
import { MapPreview } from "./MapPreview";
import "./basicMap.css";

type RulerLine = { from: Cell; to: Cell };
type Gesture = { pointer: number; from: Cell; token?: BasicToken };
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const center = (n: number) => (n + .5) * PX;

export default function BasicMapPage() {
  const id = useParams().id!;
  const { mapQuery, query, mutation } = useBasicScene(id);
  const assets = useAssetManifest(), textures = useTextureManifest();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (assets.data && textures.data) setManifests(assets.data, textures.data);
    if ((assets.data || assets.isError) && (textures.data || textures.isError)) setReady(true);
  }, [assets.data, textures.data, assets.isError, textures.isError]);

  const main = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture>();
  const [drag, setDrag] = useState<{ id: string; at: Cell }>();
  const [measure, setMeasure] = useState(false);
  const [line, setLine] = useState<RulerLine>();
  const [dialog, setDialog] = useState<"add" | BasicToken>();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#356e8d");
  const [fullscreen, setFullscreen] = useState(false);
  const [displayError, setDisplayError] = useState("");
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === main.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = async () => {
    setDisplayError("");
    try {
      if (fullscreen) await document.exitFullscreen();
      else await main.current!.requestFullscreen();
    } catch {
      setDisplayError("Celou obrazovku se nepodařilo přepnout.");
    }
  };
  const map = mapQuery.data;
  const grid = map?.mrizka ?? [];
  const tokens = query.data?.tokens ?? [];
  const placed = map ? tokens.map(token => ({ token, ...placeBasicToken(token, map) })) : [];
  const clipped = placed.filter(entry => entry.clamped);
  const error = mapQuery.error || query.error;
  const canUseMap = grid.some(row => row.length > 0);
  const openDialog = (token: BasicToken | "add") => {
    mutation.reset();
    setName(token === "add" ? "" : token.name);
    setColor("#356e8d");
    setDialog(token);
  };
  const cellAt = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return mapCell(point.x, point.y, PX, grid);
  };
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || !event.isPrimary || gesture.current || mutation.isPending) return;
    const cell = cellAt(event);
    if (!cell) return;
    const tokenId = (event.target as Element).closest("[data-basic-token]")?.getAttribute("data-basic-token");
    const token = tokens.find(t => t.id === tokenId);
    if (!measure && !token) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { from: cell, pointer: event.pointerId, token: measure ? undefined : token };
    if (measure) setLine({ from: cell, to: cell });
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    const at = cellAt(event);
    if (!at) return;
    if (active.token) setDrag({ id: active.token.id, at });
    else setLine({ from: active.from, to: at });
  };
  const end = (event: PointerEvent<SVGSVGElement>, canceled = false) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    const at = canceled ? undefined : cellAt(event);
    gesture.current = undefined;
    if (active.token) {
      const token = active.token;
      if (at && !same(active.from, at)) {
        setDrag({ id: token.id, at });
        mutation.mutate({ op: "move", id: token.id, ...at }, { onSettled: () => setDrag(undefined) });
      } else {
        setDrag(undefined);
        if (at && !fullscreen) openDialog(token);
      }
    } else {
      setLine(at && !same(active.from, at) ? { from: active.from, to: at } : undefined);
    }
  };
  const ruler = line && rulerDistance(line.from, line.to);
  const addAt = mapCell((grid[0]?.length ?? 1) * PX / 2, grid.length * PX / 2, PX, grid);
  const saveError = mutation.isError ? "Změnu se nepodařilo uložit." : "";

  return <main className="basic-map" ref={main} data-editor-shortcuts>
    <header className="basic-map-toolbar">
      <Link className="me-btn" to={`/boj/mapa/${id}`}><ArrowLeft size={16} /> Zpět na mapu</Link>
      <div className="basic-map-title"><h1>{map?.nazev || "Bojová mapa"}</h1><small>Základní režim · sdílená mapa</small></div>
      <button className="me-btn" disabled={!query.data || !canUseMap || mutation.isPending} onClick={() => openDialog("add")}><Plus size={16} /> Přidat žeton</button>
      <button className="me-btn" aria-pressed={measure} onClick={() => { setMeasure(!measure); setLine(undefined); }}><Ruler size={16} /> Měřit</button>
      <button className="me-btn" onClick={() => void toggleFullscreen()}><Maximize size={16} /> Celá obrazovka</button>
    </header>
    {fullscreen && <button className="me-btn basic-map-exit" onClick={() => void toggleFullscreen()}><Minimize size={16} /> Ukončit celou obrazovku</button>}
    {(displayError || (saveError && !dialog)) && <p className="basic-map-message" role="alert">{displayError || saveError}</p>}
    <div className="basic-map-stage">
      {map && canUseMap && ready && <MapPreview map={map} staticLighting surface={{
        className: `me-map-preview basic-map-surface${measure ? " measuring" : ""}`,
        onPointerDown: start, onPointerMove: move, onPointerUp: e => end(e),
        onPointerCancel: e => end(e, true), onLostPointerCapture: e => end(e, true),
      }}>
        {placed.map(({ token, at, clamped }) => {
          const moving = drag?.id === token.id;
          const position = moving ? drag.at : at;
          const marked = clamped && !moving;
          return <g key={token.id} data-basic-token={token.id} aria-label={marked ? `${token.name} — mimo mapu` : token.name}
            role="button" tabIndex={fullscreen ? -1 : 0}
            onKeyDown={e => {
              if (!fullscreen && !mutation.isPending && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                openDialog(token);
              }
            }}>
            <BasicTokenCoin {...token} x={position.x} y={position.y} step={PX} />
            {marked && <g transform={`translate(${center(position.x)},${center(position.y)})`} pointerEvents="none">
              <title>Žeton je mimo mapu. Zobrazuje se na okraji.</title>
              <circle r={PX * .47} fill="none" stroke="#ffdd73" strokeWidth="2" strokeDasharray="3 2" />
            </g>}
          </g>;
        })}
        {line && ruler && <g className="basic-map-ruler" pointerEvents="none">
          <line x1={center(line.from.x)} y1={center(line.from.y)} x2={center(line.to.x)} y2={center(line.to.y)} />
          <circle cx={center(line.from.x)} cy={center(line.from.y)} r="2" />
          <circle cx={center(line.to.x)} cy={center(line.to.y)} r="2" />
          <text x={center((line.from.x + line.to.x) / 2)} y={center((line.from.y + line.to.y) / 2) - 5}
            textAnchor="middle">{ruler.feet} ft · {ruler.squares} pol.</text>
        </g>}
      </MapPreview>}
      {error ? <p className="basic-map-message" role="alert">
        {error instanceof ApiError && error.status === 404 ? "Mapa nenalezena." :
          <>Mapu nebo žetony se nepodařilo načíst. <button className="me-btn" onClick={() => { void mapQuery.refetch(); void query.refetch(); }}>Zkusit znovu</button></>}
      </p> : (!map || !query.data || !ready) ? <p className="basic-map-message" role="status">Načítám sdílenou mapu…</p> :
        !canUseMap && <p className="basic-map-message" role="status">Mapa nemá žádná políčka.</p>}
    </div>
    <footer className="basic-map-help">{measure ? "Táhněte mezi dvěma políčky. Kliknutím měření smažete." :
      "Tažením přesunete žeton. Kliknutím ho přejmenujete nebo odeberete."}
      {clipped.length > 0 && <details className="basic-map-clipped">
        <summary>Žetony mimo mapu ({clipped.length})</summary>
        <ul>{clipped.map(({ token }) => <li key={token.id}><button className="me-btn" disabled={mutation.isPending}
          onClick={() => openDialog(token)}>{token.name}</button></li>)}</ul>
      </details>}
    </footer>
    {dialog && <EditorDialog title={dialog === "add" ? "Přidat žeton" : "Upravit žeton"} onClose={() => { if (!mutation.isPending) setDialog(undefined); }}>
      <form className="basic-map-form" onSubmit={e => {
        e.preventDefault();
        if (!name.trim() || mutation.isPending) return;
        mutation.mutate(dialog === "add" ? { op: "add", name, color, ...addAt } :
          { op: "rename", name, id: dialog.id }, { onSuccess: () => setDialog(undefined) });
      }}>
        <label>Název <input className="inp" value={name} onChange={e => setName(e.target.value)} required maxLength={60} /></label>
        {dialog === "add" && <label>Barva <input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>}
        {saveError && <p role="alert">{saveError}</p>}
        <div>
          {dialog !== "add" && canUseMap && clipped.some(({ token }) => token.id === dialog.id) &&
            <button className="me-btn" type="button" disabled={mutation.isPending} onClick={() =>
              mutation.mutate({ op: "move", id: dialog.id, ...addAt }, { onSuccess: () => setDialog(undefined) })}>Přesunout do středu</button>}
          {dialog !== "add" && <button className="me-btn" type="button" disabled={mutation.isPending} onClick={() =>
            mutation.mutate({ op: "remove", id: dialog.id }, { onSuccess: () => setDialog(undefined) })}>Odebrat žeton</button>}
          <button className="me-btn primary" disabled={mutation.isPending || !name.trim()}>{mutation.isPending ? "Ukládám…" : dialog === "add" ? "Přidat" : "Přejmenovat"}</button>
        </div>
      </form>
    </EditorDialog>}
  </main>;
}
