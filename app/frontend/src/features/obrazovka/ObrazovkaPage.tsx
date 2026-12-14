/* Obrazovka hráčů – promítaná obrazovka. Nikdy nebranchuje podle role:
   všechna data přicházejí player-safe ze serveru. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { get } from "../../api";
import { migrate } from "../boj/rules/migrate";
import type { BattleMapData, FxEvent, StavBoje } from "../boj/types";
import { setManifests } from "../boj/components/MapV2Layers";
import { useAssetManifest, useTextureManifest } from "../mapeditor/assets/manifest";
import { useDisplay } from "./api";
import { displayShouldReload, latestBuild, useBuildStatus, useBuildWatcher } from "../../buildVersion";
import { portraitUrl } from "../boj/components/InitiativeBar";
import { effectiveMode, transitionKey } from "./model";
import type { DisplayContent, DisplayResolved } from "./types";
import { IdleScreen } from "./screens/IdleScreen";
import { BattleScreen } from "./screens/BattleScreen";
import { InitiativeScreen } from "./screens/InitiativeScreen";
import { ImageScreen, PageScreen, TextScreen } from "./screens/MediaScreens";
import { BasicMapScreen } from "./screens/BasicMapScreen";
import "./obrazovka.css";

/** Dokument boje → StavBoje (migrate vyrobí povinná pole). */
function useStav(doc: { stav_boje?: unknown; mapa?: string } | undefined): StavBoje | null {
  return useMemo(() => {
    if (!doc) return null;
    const sb = migrate((doc.stav_boje ?? {}) as Partial<StavBoje>);
    if (!sb.map && doc.mapa) sb.map = doc.mapa;
    return sb;
  }, [doc]);
}

/** FX fronta: první načtení označí všechny fx jako viděné, nové se přehrají. */
function useFx(S: StavBoje | null) {
  const [seen, setSeen] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (S && seen === null) setSeen(new Set((S.fx || []).map(f => f.id)));
  }, [S, seen]);
  const newFx = useMemo<FxEvent[]>(
    () => (seen === null ? [] : (S?.fx || []).filter(f => !seen.has(f.id))),
    [S?.fx, seen],
  );
  const markFx = useCallback(
    (ids: string[]) => setSeen(p => new Set([...(p ?? []), ...ids].slice(-200))),
    [],
  );
  return { newFx, markFx };
}

function ModeView({ content, resolved, S, map, fx, camera }: {
  content: DisplayContent; resolved?: DisplayResolved; S: StavBoje | null;
  map: BattleMapData | null; fx: { newFx: FxEvent[]; markFx: (ids: string[]) => void };
  camera?: import("../boj/components/MapCamera").CameraRect | null;
}) {
  switch (effectiveMode(content, resolved)) {
    case "boj":
      return <BattleScreen S={S} map={map} options={content.options} fx={fx} camera={camera} />;
    case "iniciativa":
      return <InitiativeScreen S={S} battleName={resolved?.name || ""} hp={content.options.hp} />;
    case "mapa":
      return <BasicMapScreen mapId={content.map_id} options={content.options} camera={camera} />;
    case "obrazek":
      return <ImageScreen content={content} resolved={resolved} />;
    case "text":
      return <TextScreen content={content} resolved={resolved} />;
    case "stranka":
      return <PageScreen content={content} resolved={resolved} />;
    default:
      return <IdleScreen title={content.title} />;
  }
}

/** Crossfade: při změně klíče nechá starou scénu 450 ms dofadovat. */
function Crossfade({ k, children }: { k: string; children: ReactNode }) {
  const [prev, setPrev] = useState<{ k: string; node: ReactNode } | null>(null);
  const last = useRef<{ k: string; node: ReactNode }>({ k: "none", node: null });
  if (last.current.k !== k) {
    setPrev(last.current.node === null ? null : last.current);
    last.current = { k, node: children };
  } else {
    last.current.node = children;
  }
  useEffect(() => {
    if (!prev) return;
    const t = setTimeout(() => setPrev(null), 480);
    return () => clearTimeout(t);
  }, [prev]);
  return (
    <>
      {prev && <div className="obr-scene obr-scene-out">{prev.node}</div>}
      <div className="obr-scene obr-scene-in">{children}</div>
    </>
  );
}

export default function ObrazovkaPage() {
  const { sid = "hlavni" } = useParams();
  const [sp] = useSearchParams();
  const nahled = sp.get("nahled") === "1";
  const display = useDisplay(sid, nahled);
  const content = display.screen.data?.content;
  const resolved = display.screen.data?.resolved;

  // nový build → tiše se obnovit (jednou za build id, až po načtení dat obrazovky)
  useBuildWatcher();
  const buildSt = useBuildStatus();
  const screenReady = !!display.screen.data;
  useEffect(() => {
    if (buildSt === "different" && screenReady &&
        displayShouldReload(latestBuild(), sessionStorage)) {
      location.reload();
    }
  }, [buildSt, screenReady]);

  // manifesty mapových assetů (stejně jako BattlePage)
  const assetsQ = useAssetManifest();
  const texQ = useTextureManifest();
  useEffect(() => { setManifests(assetsQ.data || {}, texQ.data || {}); }, [assetsQ.data, texQ.data]);

  // přednačtení map (boj může přijít kdykoli)
  const mapsQ = useQuery({
    queryKey: ["map-data"],
    queryFn: () => get<{ bojove_mapy: BattleMapData[] }>("/api/map/data"),
    staleTime: 60_000,
  });
  const S = useStav(display.battle.data?.state);
  const fx = useFx(S);
  const map = useMemo(() => {
    const raw: any = mapsQ.data;
    const list = (raw?.bojove_mapy || raw?.data?.bojove_mapy || raw?.mapy || [])
      .map((m: any) => ({ ...(m.data || {}), ...m, data: undefined })) as BattleMapData[];
    return list.find(m => m.id === S?.map) || list[0] || null;
  }, [mapsQ.data, S?.map]);

  // karta "Na tahu" při změně aktivního žetonu
  const [turnCard, setTurnCard] = useState<string | null>(null);
  const lastActive = useRef<string | undefined>();
  const activeId = S?.ord?.[S.turn ?? -1];
  useEffect(() => {
    const changed = lastActive.current !== undefined && lastActive.current !== activeId;
    lastActive.current = activeId;
    if (activeId && changed) {
      const t = S?.tok.find(x => x.id === activeId);
      if (t) {
        setTurnCard(t.id);
        const tm = setTimeout(() => setTurnCard(null), 2500);
        return () => clearTimeout(tm);
      }
    }
  }, [activeId, S?.tok]);

  // fullscreen + ukrytí kurzoru
  const root = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (nahled) return;
    let tm: ReturnType<typeof setTimeout>;
    const wake = () => { setIdle(false); clearTimeout(tm); tm = setTimeout(() => setIdle(true), 2500); };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => { clearTimeout(tm); window.removeEventListener("pointermove", wake); window.removeEventListener("pointerdown", wake); };
  }, [nahled]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  }, []);
  useEffect(() => {
    if (nahled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && (e.key === "f" || e.key === "F")) toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("dblclick", toggleFullscreen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("dblclick", toggleFullscreen); };
  }, [nahled, toggleFullscreen]);

  // úvodní nápověda
  const [hint, setHint] = useState(!nahled);
  useEffect(() => {
    if (!hint) return;
    const tm = setTimeout(() => setHint(false), 4000);
    const off = () => setHint(false);
    window.addEventListener("pointerdown", off, { once: true });
    return () => { clearTimeout(tm); window.removeEventListener("pointerdown", off); };
  }, [hint]);

  const k = transitionKey(content);
  const activeTok = turnCard ? S?.tok.find(t => t.id === turnCard) : undefined;
  const curTok = activeId ? S?.tok.find(t => t.id === activeId) : undefined;

  return (
    <div ref={root} className={`obr-root${idle ? " obr-idle" : ""}${nahled ? " obr-nahled" : ""}`}
         data-testid="obrazovka">
      {display.screen.isError ? (
        <div className="obr-scene obr-error">Obrazovka nenalezena.</div>
      ) : !content ? (
        <div className="obr-scene obr-loading">Montelien…</div>
      ) : (
        <Crossfade k={k}>
          <ModeView content={content} resolved={resolved} S={S} map={map} fx={fx} camera={display.camera} />
        </Crossfade>
      )}

      {S && content?.mode === "boj" && (
        <div className="obr-topline">
          {(S.turn ?? -1) < 0 || !S.round
            ? resolved?.name || ""
            : <>Kolo {S.round}{curTok ? <> · Na tahu: <b>{curTok.nazev}</b></> : null}</>}
        </div>
      )}

      {activeTok && (
        <div className="obr-turncard" key={activeTok.id}>
          {portraitUrl(activeTok) && (
            <img src={portraitUrl(activeTok)!} alt="" />
          )}
          <div><span>Na tahu</span><strong>{activeTok.nazev}</strong></div>
        </div>
      )}

      <div className={`obr-curtain${content?.curtain ? " on" : ""}`} aria-hidden={!content?.curtain}>
        <span>Montelien</span>
      </div>

      {!display.connected && <div className="obr-conn">Obnovuji spojení…</div>}
      {hint && <div className="obr-hint">Klikni nebo stiskni F pro celou obrazovku</div>}
    </div>
  );
}
