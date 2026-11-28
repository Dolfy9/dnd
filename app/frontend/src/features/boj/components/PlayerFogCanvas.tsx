import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MapV2 } from "../model/mapV2";
import type { StavBoje } from "../types";
import { rasterizeAtmosphere } from "../model/atmosphereRaster";
import { fogMemoryBitmap, paintPlayerFog } from "../model/playerFog";
import { FogMemoryArtwork } from "./FogSurface";
import { useMapManifests } from "./MapV2Layers";
import { StaticRasterReady } from "./StaticMapSurface";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Fog image unavailable"));
    image.src = src;
  });
}

export function PlayerFogCanvas({map, S, image, base, view, px, visible, memory}: {
  map: MapV2; S: Pick<StavBoje,"teren"|"dvere">; image?: string; base: string;
  view: {x:number;y:number;k:number}; px: number; visible?: string; memory?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({width:0,height:0,dpr:1});
  const [art, setArt] = useState<{source:string;image:HTMLImageElement}>();
  const [painted, setPainted] = useState<string>();
  const manifests = useMapManifests();
  const ready = useContext(StaticRasterReady);
  const W = (map.mrizka[0]?.length || 1) * 24, H = map.mrizka.length * 24;
  const source = useMemo(() => renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`}><FogMemoryArtwork map={map} S={S} image={image} base={base}/></svg>), [map,S.teren,S.dvere,image,base,manifests,W,H]);
  const revision = JSON.stringify([source,visible,memory,view,size,px]);
  useEffect(() => {
    const node = canvas.current!;
    const resize = () => setSize({width:node.clientWidth,height:node.clientHeight,dpr:window.devicePixelRatio || 1});
    const observer = new ResizeObserver(resize); observer.observe(node); resize();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    rasterizeAtmosphere(source,W,H,1,1024).then(async url => {
      try { const image = await loadImage(url); if (active) setArt({source,image}); }
      finally { URL.revokeObjectURL(url); }
    }).catch(() => {});
    return () => { active = false; };
  }, [source,W,H,ready]);
  useEffect(() => {
    let active = true;
    if (!visible || !memory || !size.width || !size.height) return;
    Promise.all([loadImage(visible),loadImage(memory)]).then(([live,known]) => {
      if (!active) return;
      const node = canvas.current!, ctx = node.getContext("2d");
      if (!ctx) return;
      node.width = Math.ceil(size.width * size.dpr); node.height = Math.ceil(size.height * size.dpr);
      ctx.scale(size.dpr,size.dpr);
      paintPlayerFog(ctx,size.width,size.height,view,W*px/24,H*px/24,live,
        art?.source === source ? fogMemoryBitmap(art.image,known) : undefined);
      setPainted(revision);
    }).catch(() => {});
    return () => { active = false; };
  }, [revision,art]);
  return <div data-player-fog-canvas data-fog-memory-ready={art?.source===source} style={{position:"absolute",inset:0,pointerEvents:"none",contain:"strict",willChange:"transform"}}>
    <canvas ref={canvas} style={{width:"100%",height:"100%",display:"block",visibility:painted===revision?"visible":"hidden"}}/>
    {painted!==revision && <div data-fog-fallback style={{position:"absolute",inset:0,background:"#11151d"}}/>}
  </div>;
}
