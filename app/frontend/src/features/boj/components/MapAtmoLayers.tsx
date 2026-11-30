import { memo, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import {RasterViewport} from "./MapCamera";
import {StaticMapSurface} from "./StaticMapSurface";
import { renderToStaticMarkup } from "react-dom/server";
import { mapWalls } from "../model/mapRoutes";
import type { MapV2, MapPaintStroke } from "../model/mapV2";
import { normalizeLight } from "../model/mapV2";
import { lightBlockers } from "../model/lightGeometry";
import { finiteLightShadows,objectHeight } from "../model/objectShadows";
import { assetUrl, type AssetEntry } from "../../mapeditor/assets/manifest";
import { useMapManifests, PX } from "./MapV2Layers";
import { resolveAnimation } from "./MapMotion";
import { LightDefinition, LightProjection } from "./MapLightProjection";
import { bakeAtmosphere } from "../model/atmosphereRaster";
import { ObjectArtworkMask, ObjectShadowMask } from "./ObjectLightMask";
import {objectLights} from "../model/sourceState";
import "./mapAtmo.css";
import {WaterDiffuseMask} from "./WaterSurface";

export { GLOW } from "./MapLightProjection";
const color = (value?: string) => value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#ffb85c";
const clamp = (n: number, fallback: number, max = 1) => Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : fallback;

export function paintBounds(s:MapPaintStroke,width:number,height:number) {
  if(!s.p.length || s.p.some(p=>!p.every(Number.isFinite)))return;
  const blur=(1-s.h)*s.b*PX*.18,pad=(s.poly?0:s.b*PX/2)+Math.max(1,blur*4);
  const x=Math.max(0,Math.min(...s.p.map(p=>p[0]*PX))-pad),y=Math.max(0,Math.min(...s.p.map(p=>p[1]*PX))-pad);
  const right=Math.min(width,Math.max(...s.p.map(p=>p[0]*PX))+pad),bottom=Math.min(height,Math.max(...s.p.map(p=>p[1]*PX))+pad);
  if(right<=x || bottom<=y)return;
  return {x,y,width:right-x,height:bottom-y};
}

export const MapPaintLayer = memo(function MapPaintLayer({ map, preview }: { map: MapV2; preview?: MapPaintStroke }) {
  const { textures } = useMapManifests();
  const uid = useId().replace(/:/g, "");
  const W = (map.mrizka[0]?.length || 1) * PX, H = map.mrizka.length * PX;
  return <svg width={W} height={H} overflow="hidden" pointerEvents="none" data-map-paint>
    {(preview ? [...(map.malba || []), preview] : map.malba || []).map((s, i) => {
      const t = textures[s.t];
      if (!t || !s.p.length) return null;
      const bounds=paintBounds(s,W,H);
      if(!bounds)return null;
      const id = uid + "-" + i, blur = (1 - s.h) * s.b * PX * .18;
      const d = s.p.map(([x, y], j) => `${j ? "L" : "M"}${x * PX},${y * PX}`).join(" ")
        + (s.poly ? "Z" : s.p.length === 1 ? "l.001,0" : "");
      return <g key={s.id}>
        <defs>
          <pattern id={id + "tex"} width={t.cells * PX} height={t.cells * PX} patternUnits="userSpaceOnUse" patternTransform={s.r ? `rotate(${s.r})` : undefined}>
            <image href={assetUrl(t.src)} width={t.cells * PX} height={t.cells * PX} />
          </pattern>
          <filter id={id + "blur"} filterUnits="userSpaceOnUse" {...bounds} colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={blur} />
          </filter>
          <mask id={id + "mask"} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" style={{ maskType: "alpha" }} {...bounds}>
            <path d={d} fill={s.poly ? "white" : "none"} stroke={s.poly ? "none" : "white"} strokeWidth={s.b * PX} strokeLinecap="round" strokeLinejoin="round"
              filter={blur ? `url(#${id}blur)` : undefined} />
          </mask>
        </defs>
        {s.poly && !blur
          ? <path d={d} fill={`url(#${id}tex)`} opacity={s.o} />
          : <rect {...bounds} fill={`url(#${id}tex)`} mask={`url(#${id}mask)`} opacity={s.o} />}
      </g>;
    })}
  </svg>;
});

export function visualLights(map: MapV2, assets: Record<string, AssetEntry> = {}) {
  return [...(map.svetla || []), ...objectLights(map,assets).map(o => ({
    id: "object-" + o.id, x: o.x, y: o.y, bright: o.bright, dim: o.dim, zap:o.zap,
    color: o.color ?? (resolveAnimation({...o,zap:true},assets[o.asset])==="portal"?"#789bff":"#ffac52"), intenzita: o.intenzita ?? 1, blikani: o.anim!==false, stiny: o.stiny,
    efekt: o.efekt ?? (o.anim===false?"zadny" as const:resolveAnimation(o,assets[o.asset])==="ohen"?"plamen" as const:"mihot" as const),
  }))].filter(l => l.zap!==false && Number.isFinite(l.x) && Number.isFinite(l.y)).map(normalizeLight).map(l => ({ ...l, color: color(l.color), intenzita: clamp(l.intenzita ?? 1, 1),
    bright: clamp(l.bright, 0, 500) / 5 * PX,
    radius: (clamp(l.bright, 0, 500) + clamp(l.dim, 0, 500)) / 5 * PX }));
}

export const MapAtmosphereArtwork = memo(function MapAtmosphereArtwork({ map, doors, animated=true, layer="both", darknessMask }: { map: MapV2; doors?: Record<string, boolean>; animated?:boolean; layer?: "darkness" | "glow" | "both"; darknessMask?: string }) {
  const uid = useId().replace(/:/g, "");
  const W = (map.mrizka[0]?.length || 1) * PX, H = map.mrizka.length * PX;
  const {assets} = useMapManifests();
  const lights = visualLights(map,assets).filter(l => l.radius > 0 && l.intenzita > 0);
  const blockers = useMemo(() => lightBlockers(mapWalls(map),doors),[map.steny,map.trasy,doors]);
  const shadows=lights.map(l=>finiteLightShadows({...l,bright:l.bright/PX*5},map.objekty,assets,blockers));
  const amb = clamp(map.atmosfera?.amb ?? 1, 1);
  const vignette = clamp(map.atmosfera?.vineta ?? 0, 0);
  if (amb === 1 && !lights.length && !vignette) return null;
  return <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} overflow="hidden" pointerEvents="none">
    <defs>
      <WaterDiffuseMask id={uid+"ground"} map={map}/>
      <radialGradient id={uid+"vignette"} cx="50%" cy="48%" r="70%"><stop offset=".3" stopColor="#020711" stopOpacity="0"/><stop offset="1" stopColor="#020711" stopOpacity={vignette}/></radialGradient>
      {lights.map((l,i)=><ObjectShadowMask key={l.id} id={uid+"shadow"+i} shadows={shadows[i]} width={W} height={H}/>)}
      {layer!=="darkness" && <ObjectArtworkMask id={uid+"artwork"} objects={map.objekty || []} assets={assets} width={W} height={H}/>}
      {lights.map((l,i) => <LightDefinition key={l.id} id={uid+"light"+i} light={l} blockers={blockers} width={W} height={H} />)}
      <filter id={uid + "black"} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" /></filter>
      {lights.map((l, i) => <filter key={l.id} id={uid + "tint" + i} colorInterpolationFilters="sRGB">
        <feFlood floodColor={l.color} /><feComposite in2="SourceAlpha" operator="in" />
      </filter>)}
      <mask id={uid + "dark"} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
        <rect width={W} height={H} fill="white" />
        {lights.map((l, i) => <g key={l.id} opacity={l.intenzita} mask={`url(#${uid}ground)`}>
          <LightProjection id={uid+"light"+i} light={l} filter={uid+"black"} shadowMask={uid+"shadow"+i} />
        </g>)}
      </mask>
    </defs>
    {layer !== "glow" && <g mask={darknessMask}><rect width={W} height={H} fill={color(map.atmosfera?.barva || "#101522")}
      opacity={1 - amb} mask={`url(#${uid}dark)`} /></g>}
    {layer !== "darkness" && <g mask={`url(#${uid}ground)`}><g mask={`url(#${uid}artwork)`} style={{mixBlendMode:"screen"}}>{lights.map((l, i) => <g key={l.id} opacity={l.intenzita * .48} style={{mixBlendMode:"screen"}}>
      <LightProjection id={uid+"light"+i} light={l} filter={uid+"tint"+i} shadowMask={uid+"shadow"+i} />
    </g>)}</g></g>}
    {layer !== "glow" && vignette > 0 && <rect data-map-vignette width={W} height={H} fill={`url(#${uid}vignette)`}/>}
  </svg>;
});

export function BakedAtmosphere({dark,glow,width,height,darknessMask}:{dark:string;glow?:string;width:number;height:number;darknessMask?:string}) {
  return <>
    <image href={dark} width={width} height={height} preserveAspectRatio="none" data-atmosphere-darkness mask={darknessMask} />
    {glow && <image href={glow} width={width} height={height} preserveAspectRatio="none" data-atmosphere-glow style={{mixBlendMode:"screen"}} />}
  </>;
}

export function PublicIlluminationMask({id,illumination,width,height}:{id:string;illumination:Record<string,string>;width:number;height:number}) {
  return <mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height} data-public-illumination>
    <defs><filter id={id+"soft"} filterUnits="userSpaceOnUse" x={-PX*3} y={-PX*3} width={width+PX*6} height={height+PX*6}><feGaussianBlur stdDeviation={PX*.8}/></filter></defs>
    <rect width={width} height={height} fill="white" />
    <g filter={`url(#${id}soft)`}>{Object.entries(illumination).map(([cell,level])=>{
      if (!/^\d+,\d+$/.test(cell) || (level!=="bright" && level!=="dim")) return null;
      const [x,y]=cell.split(",").map(Number);
      if (x*PX>=width || y*PX>=height) return null;
      return <rect key={cell} x={x*PX} y={y*PX} width={PX} height={PX} fill="#000" opacity={level==="bright"?1:.55}/>;
    })}</g>
  </mask>;
}

type AtmosphereProps={map:MapV2;doors?:Record<string,boolean>;animated?:boolean;illumination?:Record<string,string>;onBaked?:(ready:boolean)=>void};

export const MapAtmosphereLayer=memo(function MapAtmosphereLayer(props:AtmosphereProps){
  const viewport=useContext(RasterViewport);
  return viewport?<ZoomAtmosphereLayer {...props}/>:<LegacyAtmosphereLayer {...props}/>;
});

function ZoomAtmosphereLayer({map,doors,illumination,onBaked}:AtmosphereProps){
  const W=(map.mrizka[0]?.length || 1)*PX,H=map.mrizka.length*PX,uid=useId().replace(/:/g,"");
  const [darkReady,setDarkReady]=useState(false),[glowReady,setGlowReady]=useState(false);
  useEffect(()=>{onBaked?.(darkReady&&glowReady);},[darkReady,glowReady,onBaked]);
  const revision=JSON.stringify([map,doors]);
  return <g data-map-atmosphere data-atmosphere-baked={darkReady&&glowReady} pointerEvents="none">
    {illumination&&<defs><PublicIlluminationMask id={uid} illumination={illumination} width={W} height={H}/></defs>}
    <g mask={illumination?`url(#${uid})`:undefined}><StaticMapSurface priority quality={.5} name="atmosphere-dark" revision={revision} width={W} height={H} onReady={setDarkReady}><MapAtmosphereArtwork map={map} doors={doors} animated={false} layer="darkness"/></StaticMapSurface></g>
    <g style={{mixBlendMode:"screen"}}><StaticMapSurface priority quality={.5} name="atmosphere-glow" revision={revision} width={W} height={H} onReady={setGlowReady}><MapAtmosphereArtwork map={map} doors={doors} animated={false} layer="glow"/></StaticMapSurface></g>
  </g>;
}

const LegacyAtmosphereLayer = memo(function LegacyAtmosphereLayer({ map, doors, animated=true, illumination, onBaked }: AtmosphereProps) {
  const { assets } = useMapManifests();
  const uid = useId().replace(/:/g, "");
  const darknessMask = illumination ? `url(#${uid}public)` : undefined;
  const W = (map.mrizka[0]?.length || 1) * PX, H = map.mrizka.length * PX;
  const lights = visualLights(map, assets).filter(l => l.radius > 0 && l.intenzita > 0);
  const ambient = clamp(map.atmosfera?.amb ?? 1, 1);
  const [dpr, setDpr] = useState(() => typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  useEffect(() => {
    const resize = () => setDpr(window.devicePixelRatio || 1);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const key = JSON.stringify([W, H, lights, lightBlockers(mapWalls(map), doors), map.objekty?.map(o=>[o.id,o.asset,o.x,o.y,o.w,o.h,o.v,o.rot,o.flip,o.stin,o.dmOnly,o.zap,o.opacity,objectHeight(o,assets[o.asset])]), ambient, map.atmosfera?.barva, map.atmosfera?.vineta, dpr]);
  const [bitmaps, setBitmaps] = useState<{ dark: string; glow: string;key:string }>();
  const [previous,setPrevious]=useState<typeof bitmaps>();
  const current=useRef<typeof bitmaps>(),urls=useRef(new Set<string>());
  const [failed, setFailed] = useState(false);
  const empty = ambient === 1 && !lights.length && !map.atmosfera?.vineta;
  useEffect(() => { onBaked?.(empty || bitmaps?.key===key || failed); }, [empty,bitmaps?.key,key,failed,onBaked]);
  useEffect(()=>()=>{urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();},[]);
  useEffect(()=>{
    if(!previous)return;
    const timer=setTimeout(()=>setPrevious(undefined),450);
    return()=>{clearTimeout(timer);for(const url of [previous.dark,previous.glow]){URL.revokeObjectURL(url);urls.current.delete(url);}};
  },[previous]);
  useEffect(() => {
    let active = true;
    if (empty) { setPrevious(current.current);current.current=undefined;setBitmaps(undefined); setFailed(false); return; }
    const timer = setTimeout(async () => {
      try {
        const dark = renderToStaticMarkup(<MapAtmosphereArtwork map={map} doors={doors} animated={animated} layer="darkness" />);
        const glow = renderToStaticMarkup(<MapAtmosphereArtwork map={map} doors={doors} animated={animated} layer="glow" />);
        const result = await bakeAtmosphere(dark, glow, W, H, dpr, false, JSON.stringify([key,map.objekty?.map(o=>assets[o.asset])]));
        if (active) {
          urls.current.add(result.dark);urls.current.add(result.glow);
          setPrevious(current.current);current.current={...result,key};setBitmaps(current.current);setFailed(false);
        }
        else { URL.revokeObjectURL(result.dark); URL.revokeObjectURL(result.glow); }
      } catch {
        if (active) setFailed(true);
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key]);
  if (empty && !previous) return null;
  return <g data-map-atmosphere data-atmosphere-baked={!!bitmaps} pointerEvents="none">
    {illumination && <defs><PublicIlluminationMask id={uid+"public"} illumination={illumination} width={W} height={H}/></defs>}
    {previous && <g key={previous.dark} className="source-raster-leave"><BakedAtmosphere dark={previous.dark} glow={previous.glow} width={W} height={H} darknessMask={darknessMask}/></g>}
    {bitmaps ? <g key={bitmaps.dark} className="source-raster-enter"><BakedAtmosphere dark={bitmaps.dark} glow={bitmaps.glow} width={W} height={H} darknessMask={darknessMask} /></g> : failed ? <MapAtmosphereArtwork map={map} doors={doors} animated={animated} darknessMask={darknessMask} />
      : !previous && <rect width={W} height={H} fill={color(map.atmosfera?.barva || "#101522")} opacity={1 - ambient} mask={darknessMask} />}
  </g>;
});
