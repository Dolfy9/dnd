import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Grid3x3, Maximize, Minimize, MonitorUp, Plus, Ruler } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, post } from "../../../api";
import { canEditInView, useApp } from "../../../store";
import { PX, setManifests } from "../../boj/components/MapV2Layers";
import { BasicTokenCoin } from "../../boj/components/TokenCoin";
import { WEATHER, type MapWeather } from "../../boj/model/mapV2";
import { sourceMap, sourceOn, toggleable } from "../../boj/model/sourceState";
import { useAssetManifest, useTextureManifest } from "../assets/manifest";
import { basicRectFromCamera, distance, FIT, midpoint, moveCamera, type Point } from "../state/basicCamera";
import { basicEnvironmentMap, DAYTIMES, mapCell, placeBasicToken, useBasicScene, type BasicToken, type Cell, type Daytime, type FixtureOperation } from "../state/basicMap";
import { EditorDialog } from "./EditorChrome";
import { BasicPortraitPicker, portraitUrl } from "./BasicPortraitPicker";
import { MapPreview } from "./MapPreview";
import { BasicGridLines, BasicRulerLine } from "./BasicOverlay";
import { ProjectionChip } from "../../boj/components/ProjectionChip";
import { useCameraRelay } from "../../boj/state/useCameraRelay";
import { projectToScreen } from "../../obrazovka/api";
import { toast } from "../../../components/ui";
import "./basicMap.css";

type RulerLine = { from: Cell; to: Cell };
type Gesture = { pointer: number; from: Cell; token?: BasicToken; fixture?: FixtureOperation & { start: Point } };
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const center = (n: number) => (n + .5) * PX;

export default function BasicMapPage() {
  const id = useParams().id!;
  const { mapQuery, query, mutation } = useBasicScene(id);
  const qc = useQueryClient();
  const dm = useApp(canEditInView);
  const assets = useAssetManifest(), textures = useTextureManifest();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (assets.data && textures.data) setManifests(assets.data, textures.data);
    if ((assets.data || assets.isError) && (textures.data || textures.isError)) setReady(true);
  }, [assets.data, textures.data, assets.isError, textures.isError]);

  const main = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const [camera, setCamera] = useState(FIT);
  const [panning, setPanning] = useState(false);
  const gesture = useRef<Gesture>();
  const [drag, setDrag] = useState<{ id: string; at: Cell }>();
  const [measure, setMeasure] = useState(false);
  const [line, setLine] = useState<RulerLine>();
  const [shareRuler, setShareRuler] = useState(true);
  const [dialog, setDialog] = useState<"add" | BasicToken>();
  const [confirmReset, setConfirmReset] = useState(false);
  const [showEnvironment, setShowEnvironment] = useState(false);
  const [unlockDoor, setUnlockDoor] = useState<string>();
  const [fixtureNotice, setFixtureNotice] = useState("");
  const [hoveredSource, setHoveredSource] = useState<string>();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#356e8d");
  const [portrait, setPortrait] = useState<string>();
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
  const fixtures = query.data?.fixtures;
  const environment = query.data?.environment;
  const visibleMap = useMemo(() => map && basicEnvironmentMap(sourceMap(map, fixtures?.sources), environment), [map, fixtures?.sources, environment]);
  const doors = map?.steny?.filter(wall => wall.typ === "door") ?? [];
  const doorOpen = (wall: typeof doors[number]) => fixtures?.doors?.[wall.id] ?? !!wall.open;
  const activateFixture = (fixture: FixtureOperation) => {
    if (!query.data || mutation.isPending) return;
    mutation.reset();
    setFixtureNotice("");
    const door = fixture.op === "toggle-door" ? doors.find(wall => wall.id === fixture.id) : undefined;
    if (door?.locked && !doorOpen(door)) {
      if (dm) setUnlockDoor(door.id);
      else setFixtureNotice("Dveře jsou zamčené.");
      return;
    }
    mutation.mutate(fixture);
  };
  const sources = [...(map?.svetla ?? []), ...(map?.objekty?.filter(o => toggleable(o, assets.data?.[o.asset])) ?? [])];
  const sourceControls = new Map<string, { source: typeof sources[number]; on: boolean }>();
  for (const source of sources) {
    const key = `${source.x},${source.y}`;
    const current = sourceControls.get(key);
    sourceControls.set(key, { source: current?.source ?? source, on: !!current?.on || sourceOn(source, fixtures?.sources) });
  }
  const grid = map?.mrizka ?? [];
  const width = (grid[0]?.length || 1) * PX, height = grid.length * PX;
  useEffect(() => { setCamera(FIT); }, [width, height]);

  // předání kamery PJ na obrazovku hráčů (režim "mapa")
  const camRelay = useCameraRelay({ map: id }, dm);
  const camRelayRef = useRef(camRelay);
  camRelayRef.current = camRelay;
  const lastCamSent = useRef(0);
  useEffect(() => {
    if (!dm || !width || !height) return;
    const emit = () => {
      lastCamSent.current = Date.now();
      camRelayRef.current(basicRectFromCamera(camera, width, height, PX));
    };
    const delay = 100 - (Date.now() - lastCamSent.current);
    if (delay <= 0) emit();
    else { const t = setTimeout(emit, delay); return () => clearTimeout(t); }
  }, [camera, dm, width, height]);
  useEffect(() => {
    if (!dm || !stage.current) return;
    const ro = new ResizeObserver(() => {
      camRelayRef.current(basicRectFromCamera(camera, width, height, PX));
    });
    ro.observe(stage.current);
    return () => ro.disconnect();
  }, [dm, camera, width, height]);
  const world = (svg: SVGSVGElement, client: Point) => {
    const matrix = svg.getScreenCTM();
    return matrix && new DOMPoint(client.x, client.y).matrixTransform(matrix.inverse());
  };
  useEffect(() => {
    const node = stage.current!;
    const wheel = (event: WheelEvent) => {
      const svg = node.querySelector<SVGSVGElement>(".basic-map-surface");
      if (!svg || pointers.current.size) return;
      const at = world(svg, { x: event.clientX, y: event.clientY });
      if (!at) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 160 : 1);
      setCamera(c => moveCamera(c, { x: width, y: height }, at, at, Math.exp(-delta * .002)));
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [width, height]);
  const zoomBy = (factor: number) => setCamera(c => {
    const center = { x: c.x + width / (2 * c.zoom), y: c.y + height / (2 * c.zoom) };
    return moveCamera(c, { x: width, y: height }, center, center, factor);
  });
  const tokens = query.data?.tokens ?? [];
  const placed = map ? tokens.map(token => ({ token, ...placeBasicToken(token, map) })) : [];
  const clipped = placed.filter(entry => entry.clamped);
  const error = mapQuery.error || query.error;
  const canUseMap = grid.some(row => row.length > 0);
  const openDialog = (token: BasicToken | "add") => {
    mutation.reset();
    setName(token === "add" ? "" : token.name);
    setColor(token === "add" ? "#356e8d" : token.color);
    setPortrait(token === "add" ? undefined : token.portrait);
    setDialog(token);
  };
  const cellAt = (event: PointerEvent<SVGSVGElement>) => {
    const point = world(event.currentTarget, { x: event.clientX, y: event.clientY });
    if (point) return mapCell(point.x, point.y, PX, grid);
  };
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || pointers.current.size >= 2 || (pointers.current.size && event.pointerType !== "touch")) return;
    const cell = cellAt(event);
    if (!cell) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      if (measure) setLine(undefined);
      gesture.current = undefined;
      setDrag(undefined);
      setPanning(true);
      return;
    }
    const tokenId = (event.target as Element).closest("[data-basic-token]")?.getAttribute("data-basic-token");
    const token = tokens.find(t => t.id === tokenId);
    const door = (event.target as Element).closest("[data-door]")?.getAttribute("data-door");
    const source = (event.target as Element).closest("[data-basic-source]")?.getAttribute("data-basic-source");
    const fixture: FixtureOperation | undefined = door ? { op: "toggle-door", id: door } : source ? { op: "toggle-source", id: source } : undefined;
    if (!measure && !token && fixture && query.data && !mutation.isPending) {
      gesture.current = { from: cell, pointer: event.pointerId, fixture: { ...fixture, start: { x: event.clientX, y: event.clientY } } };
      return;
    }
    if (!measure && (!token || mutation.isPending)) { setPanning(true); return; }
    gesture.current = { from: cell, pointer: event.pointerId, token: measure ? undefined : token };
    if (measure) setLine({ from: cell, to: cell });
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const after = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, after);
    let active = gesture.current;
    if (active?.fixture) {
      if (distance(active.fixture.start, after) < 5) return;
      gesture.current = active = undefined;
      setPanning(true);
    }
    if (!active) {
      const sibling = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
      const from = world(event.currentTarget, sibling ? midpoint(before, sibling) : before);
      const to = world(event.currentTarget, sibling ? midpoint(after, sibling) : after);
      const scale = sibling ? Math.max(1, distance(after, sibling)) / Math.max(1, distance(before, sibling)) : 1;
      if (from && to) setCamera(c => moveCamera(c, { x: width, y: height }, from, to, scale));
      return;
    }
    if (active.pointer !== event.pointerId) return;
    const at = cellAt(event);
    if (!at) return;
    if (active.token) setDrag({ id: active.token.id, at });
    else setLine({ from: active.from, to: at });
  };
  const end = (event: PointerEvent<SVGSVGElement>, canceled = false) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (!pointers.current.size) setPanning(false);
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    const at = canceled ? undefined : cellAt(event);
    gesture.current = undefined;
    if (active.fixture) {
      if (at) activateFixture({ op: active.fixture.op, id: active.fixture.id });
    } else if (active.token) {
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
  const sharedRuler = environment?.ruler;
  useEffect(() => {
    if (!dm) return;
    if (!shareRuler) {
      if (sharedRuler) void post(`/api/map/bojove/${encodeURIComponent(id)}/zakladni`, { op: "set-ruler", ruler: null }).catch(() => undefined);
      return;
    }
    const timer = setTimeout(() => {
      const same = (a?: RulerLine) => a?.from.x === line?.from.x && a?.from.y === line?.from.y && a?.to.x === line?.to.x && a?.to.y === line?.to.y;
      if (line ? same(sharedRuler) : !sharedRuler) return;
      void post(`/api/map/bojove/${encodeURIComponent(id)}/zakladni`, { op: "set-ruler", ruler: line ?? null }).catch(() => undefined);
    }, 120);
    return () => clearTimeout(timer);
  }, [dm, shareRuler, line, id, sharedRuler]);
  const shownRuler = line ?? sharedRuler;
  const addAt = mapCell((grid[0]?.length ?? 1) * PX / 2, grid.length * PX / 2, PX, grid);
  const saveError = mutation.isError ? "Změnu se nepodařilo uložit." : "";
  const environmentButton = dm && <button className={`me-btn${fullscreen ? " basic-map-environment-button" : ""}`}
    disabled={!query.data || !canUseMap || mutation.isPending}
    onClick={() => { mutation.reset(); setShowEnvironment(true); }}>Počasí a denní doba</button>;

  return <main className="basic-map" ref={main} data-editor-shortcuts>
    <header className="basic-map-toolbar">
      <Link className="me-btn" to={`/boj/mapa/${id}`}><ArrowLeft size={16} /> Zpět na mapu</Link>
      <div className="basic-map-title"><h1>{map?.nazev || "Bojová mapa"}</h1><small>Základní režim · sdílená mapa</small></div>
      <button className="me-btn" disabled={!query.data || !canUseMap || mutation.isPending} onClick={() => openDialog("add")}><Plus size={16} /> Přidat žeton</button>
      <button className="me-btn" disabled={!tokens.length || mutation.isPending} onClick={() => {
        mutation.reset();
        setConfirmReset(true);
      }}>Resetovat</button>
      <button className="me-btn" aria-pressed={measure} onClick={() => { setMeasure(!measure); setLine(undefined); }}><Ruler size={16} /> Měřit</button>
      {dm && <button className="me-btn" aria-pressed={shareRuler} title="Hráči vidí tvoje měření" onClick={() => setShareRuler(!shareRuler)}>Měření vidí hráči</button>}
      {dm && <button className="me-btn" aria-pressed={!!environment?.grid} disabled={!query.data || !canUseMap || mutation.isPending}
        onClick={() => mutation.mutate({ op: "set-grid", grid: !environment?.grid })}><Grid3x3 size={16} /> Mřížka</button>}
      {!fullscreen && environmentButton}
      {dm && <button className="me-btn" disabled={!canUseMap}
        onClick={() => void projectToScreen(qc, "hlavni", { mode: "mapa", map_id: id })
          .then(() => toast("Mapa se promítá na obrazovce hráčů", "ok"))
          .catch(e => toast(e instanceof Error ? e.message : "Promítání selhalo", "err"))}>
        <MonitorUp size={16} /> Promítnout</button>}
      {dm && <ProjectionChip target={{ map: id }} onToast={toast} />}
      <button className="me-btn" onClick={() => void toggleFullscreen()}><Maximize size={16} /> Celá obrazovka</button>
    </header>
    {fullscreen && <button className="me-btn basic-map-exit" onClick={() => void toggleFullscreen()}><Minimize size={16} /> Ukončit celou obrazovku</button>}
    {fullscreen && environmentButton}
    {(displayError || (saveError && !dialog && !confirmReset && !unlockDoor && !showEnvironment)) && <p className="basic-map-message" role="alert">{displayError || saveError}</p>}
    {fixtureNotice && <p className="basic-map-message" role="status">{fixtureNotice}</p>}
    <div className="basic-map-stage" ref={stage}>
      {visibleMap && canUseMap && ready && <MapPreview map={visibleMap} staticLighting showWeather doors={fixtures?.doors} surface={{
        className: `me-map-preview basic-map-surface${measure ? " measuring" : ""}${panning ? " panning" : ""}`,
        viewBox: `${camera.x} ${camera.y} ${width / camera.zoom} ${height / camera.zoom}`,
        onPointerDown: start, onPointerMove: move, onPointerUp: e => end(e),
        onPointerCancel: e => end(e, true), onLostPointerCapture: e => end(e, true),
      }}>
        {environment?.grid && <BasicGridLines columns={grid[0]?.length || 1} rows={grid.length} />}
        {doors.map(wall => {
          const open = doorOpen(wall);
          const label = open ? "Zavřít dveře" : wall.locked ? "Zamčené dveře" : "Otevřít dveře";
          return <circle key={wall.id} className="basic-fixture basic-door" data-door={wall.id} role="button" tabIndex={measure ? -1 : 0}
            aria-label={label} aria-pressed={open} cx={(wall.a[0] + wall.b[0]) * PX / 2} cy={(wall.a[1] + wall.b[1]) * PX / 2} r={8}
            onKeyDown={event => {
              if (!measure && query.data && !mutation.isPending && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                activateFixture({ op: "toggle-door", id: wall.id });
              }
            }}><title>{label}</title></circle>;
        })}
        {[...sourceControls.values()].map(({ source, on }) => {
          const label = on ? "Zhasnout světlo" : "Rozsvítit světlo";
          return <g key={source.id} className="basic-fixture basic-source" data-basic-source={source.id} role="button"
            data-hovered={hoveredSource === source.id || undefined}
            tabIndex={measure ? -1 : 0} aria-label={label} aria-pressed={on} transform={`translate(${source.x * PX},${source.y * PX})`}
            onPointerEnter={event => { if (event.pointerType !== "touch") setHoveredSource(source.id); }}
            onPointerLeave={() => setHoveredSource(undefined)}
            onKeyDown={event => {
              if (!measure && query.data && !mutation.isPending && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                activateFixture({ op: "toggle-source", id: source.id });
              }
            }}>
            <title>{label}</title>
            <circle r={7} fill={on ? "#ffe497" : "#29221b"} stroke={on ? "#3e2b11" : "#c6a775"} />
            <path d="M 0 -4 L 2.5 0 L 2.5 2 L 0 4 L -2.5 2 L -2.5 0 Z" fill={on ? "#ae560b" : "#c6a775"} pointerEvents="none" />
          </g>;
        })}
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
            <BasicTokenCoin {...token} portrait={token.portrait && portraitUrl(token.portrait)} x={position.x} y={position.y} step={PX} />
            {marked && <g transform={`translate(${center(position.x)},${center(position.y)})`} pointerEvents="none">
              <title>Žeton je mimo mapu. Zobrazuje se na okraji.</title>
              <circle r={PX * .47} fill="none" stroke="#ffdd73" strokeWidth="2" strokeDasharray="3 2" />
            </g>}
          </g>;
        })}
        {shownRuler && <BasicRulerLine line={shownRuler} />}
      </MapPreview>}
      {map && canUseMap && ready && <div className="basic-map-zoom" role="group" aria-label="Přiblížení mapy">
        <button className="me-btn" aria-label="Oddálit" onClick={() => zoomBy(1 / 1.3)} disabled={camera.zoom === 1}>−</button>
        <button className="me-btn" onClick={() => setCamera(FIT)}>Celá mapa</button>
        <button className="me-btn" aria-label="Přiblížit" onClick={() => zoomBy(1.3)} disabled={camera.zoom === 8}>+</button>
      </div>}
      {error ? <p className="basic-map-message" role="alert">
        {error instanceof ApiError && error.status === 404 ? "Mapa nenalezena." :
          <>Mapu nebo žetony se nepodařilo načíst. <button className="me-btn" onClick={() => { void mapQuery.refetch(); void query.refetch(); }}>Zkusit znovu</button></>}
      </p> : (!map || !query.data || !ready) ? <p className="basic-map-message" role="status">Načítám sdílenou mapu…</p> :
        !canUseMap && <p className="basic-map-message" role="status">Mapa nemá žádná políčka.</p>}
    </div>
    <footer className="basic-map-help">{measure ? "Táhněte mezi dvěma políčky. Kliknutím měření smažete." :
      "Táhněte žeton nebo volnou plochu mapy. Kolečkem přiblížíte mapu. Kliknutím přepnete dveře nebo světlo."}
      {clipped.length > 0 && <details className="basic-map-clipped">
        <summary>Žetony mimo mapu ({clipped.length})</summary>
        <ul>{clipped.map(({ token }) => <li key={token.id}><button className="me-btn" disabled={mutation.isPending}
          onClick={() => openDialog(token)}>{token.name}</button></li>)}</ul>
      </details>}
    </footer>
    {dm && showEnvironment && <EditorDialog title="Počasí a denní doba" initialFocus="select" onClose={() => setShowEnvironment(false)}>
      <div className="basic-map-form">
        <label>Počasí <select className="inp" value={environment?.weather ?? "map"} disabled={mutation.isPending}
          onChange={e => mutation.mutate({ op: "set-weather", weather: e.target.value === "map" ? null : e.target.value as MapWeather["typ"] })}>
          <option value="map">Podle mapy</option>
          {WEATHER.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Denní doba <select className="inp" value={environment?.daytime ?? "map"} disabled={mutation.isPending}
          onChange={e => mutation.mutate({ op: "set-daytime", daytime: e.target.value === "map" ? null : e.target.value as Daytime })}>
          <option value="map">Podle mapy</option>
          {Object.entries(DAYTIMES).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {saveError && <p role="alert">{saveError}</p>}
      </div>
    </EditorDialog>}
    {confirmReset && <EditorDialog title="Resetovat žetony" initialFocus="[data-cancel]"
      onClose={() => { if (!mutation.isPending) setConfirmReset(false); }}>
      <div className="basic-map-form">
        <p>Odebrat všechny žetony z této sdílené mapy? Tuto změnu nelze vrátit.</p>
        {saveError && <p role="alert">{saveError}</p>}
        <div>
          <button className="me-btn" data-cancel disabled={mutation.isPending} onClick={() => setConfirmReset(false)}>Zrušit</button>
          <button className="me-btn primary" disabled={mutation.isPending} onClick={() =>
            mutation.mutate({ op: "reset" }, { onSuccess: () => { setConfirmReset(false); setLine(undefined); } })}>
            {mutation.isPending ? "Ukládám…" : "Odebrat všechny žetony"}
          </button>
        </div>
      </div>
    </EditorDialog>}
    {unlockDoor && <EditorDialog title="Zamčené dveře" initialFocus="[data-cancel]"
      onClose={() => { if (!mutation.isPending) setUnlockDoor(undefined); }}>
      <div className="basic-map-form">
        <p>Dveře jsou zamčené. Odemknout a otevřít?</p>
        {saveError && <p role="alert">{saveError}</p>}
        <div>
          <button className="me-btn" data-cancel disabled={mutation.isPending} onClick={() => setUnlockDoor(undefined)}>Zrušit</button>
          <button className="me-btn primary" disabled={mutation.isPending || !dm} onClick={() =>
            mutation.mutate({ op: "unlock-door", id: unlockDoor }, { onSuccess: () => setUnlockDoor(undefined) })}>Odemknout</button>
        </div>
      </div>
    </EditorDialog>}
    {dialog && <EditorDialog className="basic-token-dialog" title={dialog === "add" ? "Přidat žeton" : "Upravit žeton"} onClose={() => { if (!mutation.isPending) setDialog(undefined); }}>
      <form className="basic-map-form" onSubmit={e => {
        e.preventDefault();
        if (!name.trim() || mutation.isPending) return;
        mutation.mutate(dialog === "add" ? { op: "add", name, color, portrait, ...addAt } :
          { op: "rename", name, id: dialog.id, color, ...(portrait !== dialog.portrait ? { portrait: portrait ?? null } : {}) },
          { onSuccess: () => setDialog(undefined) });
      }}>
        <label>Název <input className="inp" value={name} onChange={e => setName(e.target.value)} required maxLength={60} /></label>
        <label>Barva okraje <input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
        <BasicPortraitPicker value={portrait} onChange={setPortrait} />
        {saveError && <p role="alert">{saveError}</p>}
        <div>
          {dialog !== "add" && canUseMap && clipped.some(({ token }) => token.id === dialog.id) &&
            <button className="me-btn" type="button" disabled={mutation.isPending} onClick={() =>
              mutation.mutate({ op: "move", id: dialog.id, ...addAt }, { onSuccess: () => setDialog(undefined) })}>Přesunout do středu</button>}
          {dialog !== "add" && <button className="me-btn" type="button" disabled={mutation.isPending} onClick={() =>
            mutation.mutate({ op: "remove", id: dialog.id }, { onSuccess: () => setDialog(undefined) })}>Odebrat žeton</button>}
          <button className="me-btn primary" disabled={mutation.isPending || !name.trim()}>{mutation.isPending ? "Ukládám…" : dialog === "add" ? "Přidat" : "Uložit žeton"}</button>
        </div>
      </form>
    </EditorDialog>}
  </main>;
}
