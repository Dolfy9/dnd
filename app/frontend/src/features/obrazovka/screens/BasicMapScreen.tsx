/* Základní (sdílená) bojová mapa na obrazovce: read-only, kamera PJ nebo celá mapa. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CameraRect } from "../../boj/components/MapCamera";
import { BasicTokenCoin } from "../../boj/components/TokenCoin";
import { PX } from "../../boj/components/MapV2Layers";
import { sourceMap } from "../../boj/model/sourceState";
import { basicEnvironmentMap, placeBasicToken, useBasicScene } from "../../mapeditor/state/basicMap";
import { viewBoxForRect } from "../../mapeditor/state/basicCamera";
import { portraitUrl } from "../../mapeditor/components/BasicPortraitPicker";
import { MapPreview } from "../../mapeditor/components/MapPreview";
import { BasicGridLines, BasicRulerLine } from "../../mapeditor/components/BasicOverlay";
import type { DisplayOptions } from "../types";

type Vb = { x: number; y: number; w: number; h: number };
const reducedMotion = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plynulý přesun viewBoxu (~240 ms); velké skoky / reduced-motion → snap. */
function useTweenViewBox(target: Vb | null): Vb | null {
  const [vb, setVb] = useState<Vb | null>(target);
  const anim = useRef<number>(0);
  useEffect(() => {
    if (!target) { setVb(null); return; }
    setVb(prev => {
      if (!prev) return target;
      const huge = Math.hypot(target.x - prev.x, target.y - prev.y) > Math.max(target.w, target.h) * 2;
      if (huge || reducedMotion()) return target;
      const from = prev, to = target, t0 = performance.now();
      cancelAnimationFrame(anim.current);
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 240);
        const e = 1 - Math.pow(1 - k, 3);
        setVb({
          x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e,
          w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e,
        });
        if (k < 1) anim.current = requestAnimationFrame(step);
      };
      anim.current = requestAnimationFrame(step);
      return prev; // animace setuje vb postupně
    });
    return () => cancelAnimationFrame(anim.current);
  }, [target]);
  return vb;
}

export function BasicMapScreen({ mapId, options, camera }: {
  mapId: string;
  options: DisplayOptions;
  camera?: CameraRect | null;
}) {
  const { mapQuery, query } = useBasicScene(mapId);
  const map = mapQuery.data;
  const scene = query.data;
  const fixtures = scene?.fixtures;
  const visibleMap = useMemo(
    () => map && basicEnvironmentMap(sourceMap(map, fixtures?.sources), scene?.environment),
    [map, fixtures?.sources, scene?.environment]);

  const W = map ? (map.mrizka[0]?.length || 1) * PX : 0;
  const H = map ? map.mrizka.length * PX : 0;
  const target = useMemo<Vb | null>(() => {
    if (!map) return null;
    if (options.camera === "pj" && camera) return viewBoxForRect(camera, PX);
    return { x: 0, y: 0, w: W, h: H }; // "cela" i výchozí: celá mapa
  }, [map, options.camera, camera, W, H]);
  const vb = useTweenViewBox(target);

  if (!visibleMap || !scene) {
    return (
      <div className="obr-idle-screen">
        <h1 className="obr-logo">Montelien</h1>
        <div className="obr-subtitle">Načítám mapu…</div>
      </div>
    );
  }

  const placed = (scene.tokens ?? []).map(token => ({ token, ...placeBasicToken(token, map!) }));
  return (
    <div className="obr-basicmap">
      <MapPreview map={visibleMap} staticLighting showWeather doors={fixtures?.doors}
        surface={{ className: "me-map-preview obr-basicmap-surface",
                  viewBox: vb ? `${vb.x} ${vb.y} ${vb.w} ${vb.h}` : `0 0 ${W} ${H}` }}>
        {scene.environment?.grid && <BasicGridLines columns={map!.mrizka[0]?.length || 1} rows={map!.mrizka.length} />}
        {placed.map(({ token, at, clamped }) => (
          <g key={token.id} data-basic-token={token.id} aria-label={token.name}>
            <BasicTokenCoin {...token}
              portrait={token.portrait && portraitUrl(token.portrait)}
              x={at.x} y={at.y} step={PX} showName={options.names} />
            {clamped && <circle cx={(at.x + .5) * PX} cy={(at.y + .5) * PX} r={PX * .47}
              fill="none" stroke="#ffdd73" strokeWidth={2} strokeDasharray="3 2" pointerEvents="none" />}
          </g>
        ))}
        {scene.environment?.ruler && <BasicRulerLine line={scene.environment.ruler} />}
      </MapPreview>
    </div>
  );
}
