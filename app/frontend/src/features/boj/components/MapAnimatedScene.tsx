import { memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {CameraContext} from "./MapCamera";
import type { MapV2 } from "../model/mapV2";
import type { StavBoje } from "../types";
import { assetUrl, assetSrc, type AssetEntry } from "../../mapeditor/assets/manifest";
import { terrainProp, terrainTexture } from "../model/terrainArt";
import { MapObjectLayer, useMapManifests } from "./MapV2Layers";
import { animationPhase, FX, resolveAnimation, viewportMaskStyle } from "./MapMotion";
import { MapAnimatedLights } from "./MapAnimatedLights";
import {contactShadowPlan,MapContactShadows} from "./MapContactShadows";
import {MapRouteLayer} from "./MapRouteLayer";
import {castsShadow} from "../model/objectShadows";
import {toggleable} from "../model/sourceState";
import type {MapObject} from "../model/mapV2";
import {SourceArtwork} from "./SourceArtwork";
import {StaticMapSurface} from "./StaticMapSurface";

const water = (id: string) => /voda|melcina|more|vlny/.test(id);
export const flatSceneObject = (o:MapObject,a?:AssetEntry) => (o.z ?? a?.z ?? 0)<0 && o.stin===false && o.anim===false && !a?.blend && !(o.light ?? a?.light)?.intenzita && !(o.light ?? a?.light)?.bright && !(o.light ?? a?.light)?.dim;
export function sceneObjectVisible(x:number,y:number,w:number,h:number,view:{x:number;y:number;k:number},px:number,viewport?:{width:number;height:number}) {
  if(!viewport)return true;
  const scale=view.k*px/24,r=Math.hypot(w,h)*24*.8+48;
  return (x*24+r)*scale+view.x>0 && (y*24+r)*scale+view.y>0 && (x*24-r)*scale+view.x<viewport.width && (y*24-r)*scale+view.y<viewport.height;
}
export function waterBounds(map:MapV2) {
  const points:number[][]=[];
  map.mrizka.forEach((row,y)=>[...row].forEach((c,x)=>{
    if(water(map.textury?.[x+","+y] || terrainTexture(c,map.podklad)))points.push([x,y],[x+1,y+1]);
  }));
  for(const s of map.malba || [])if(water(s.t))for(const [x,y] of s.p){const pad=s.poly?0:s.b;points.push([x-pad,y-pad],[x+pad,y+pad]);}
  if(!points.length)return;
  const left=Math.max(0,Math.min(...points.map(p=>p[0]))*24),top=Math.max(0,Math.min(...points.map(p=>p[1]))*24);
  return {left,top,width:Math.min((map.mrizka[0]?.length || 1)*24,Math.max(...points.map(p=>p[0]))*24)-left,height:Math.min(map.mrizka.length*24,Math.max(...points.map(p=>p[1]))*24)-top};
}
export function waterMask(map: MapV2, bounds?:{left:number;top:number;width:number;height:number}) {
  const shapes: string[] = [];
  map.mrizka.forEach((row,y) => [...row].forEach((c,x) => {
    if (water(map.textury?.[x+","+y] || terrainTexture(c,map.podklad))) shapes.push(`<rect x="${x*24}" y="${y*24}" width="24.5" height="24.5" fill="white"/>`);
  }));
  if (!shapes.length && !map.malba?.some(s => water(s.t))) return "";
  for (const s of map.malba || []) {
    const d = s.p.map(([x,y],i) => `${i ? "L" : "M"}${x*24},${y*24}`).join(" ") + (s.poly ? "Z" : s.p.length === 1 ? "l.001,0" : "");
    const fill = water(s.t) ? "white" : "black";
    shapes.push(`<path d="${d}" fill="${s.poly ? fill : "none"}" stroke="${s.poly ? "none" : fill}" stroke-width="${s.b*24}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.o}"/>`);
  }
  const W=(map.mrizka[0]?.length || 1)*24,H=map.mrizka.length*24;
  const {left=0,top=0,width=W,height=H}=bounds || {};
  return "url(\"data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}"><mask id="m" maskUnits="userSpaceOnUse" x="${left}" y="${top}" width="${width}" height="${height}"><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="black"/>${shapes.join("")}</mask><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="white" mask="url(#m)"/></svg>`) + "\")";
}

export const MapAnimatedScene = memo(function MapAnimatedScene({ map, view, px = 24, children, details, dm, terrain = true, objects = true, lights = true, routes = true, illustration = false, overrides, doors, visibilityMask, raster = false }: {
  map: MapV2; view: {x:number;y:number;k:number}; px?: number; children: ReactNode; details?: ReactNode; dm?: boolean;
  terrain?: boolean; objects?: boolean; lights?: boolean; routes?:boolean; illustration?: boolean; overrides?: StavBoje["teren"]; doors?:Record<string,boolean>; visibilityMask?: string; raster?: boolean;
}) {
  const { assets } = useMapManifests();
  const camera=useContext(CameraContext);
  const sceneRef=useRef<HTMLDivElement>(null);
  const [viewport,setViewport]=useState<{width:number;height:number}>();
  useEffect(()=>{const node=sceneRef.current;if(!node)return;const observer=new ResizeObserver(()=>setViewport({width:node.clientWidth,height:node.clientHeight}));observer.observe(node);return()=>observer.disconnect();},[]);
  const waterBox=useMemo(()=>waterBounds(map),[map.mrizka,map.textury,map.malba,map.podklad]);
  const mask = useMemo(() => waterMask(map,waterBox), [map.mrizka,map.textury,map.malba,map.podklad,waterBox]);
  const W = (map.mrizka[0]?.length || 1)*24, H = map.mrizka.length*24;
  const staticRevision=useMemo(()=>JSON.stringify([map,overrides,doors,illustration,dm,assets]),[map,overrides,doors,illustration,dm,assets]);
  const flatObjects=useMemo(()=>map.objekty?.filter(o=>flatSceneObject(o,assets[o.asset])) || [],[map.objekty,assets]);
  const contactPlan=useMemo(()=>contactShadowPlan(map,assets,doors),[map,assets,doors]),directional=new Set(contactPlan.map(s=>s.id));
  const visible = (x:number,y:number,w:number,h:number) => !!camera || sceneObjectVisible(x,y,w,h,view,px,viewport);
  const sprite = (id: string, src: string, anim: string, x: number, y: number, w: number, h: number, rot = 0, flip = false, opacity = 1, blend?: AssetEntry["blend"],source?:MapObject) =>
    <div key={id} data-source-id={source?.id} data-source-state={source?(source.zap===false?"off":"on"):undefined} className="map-dom-sprite" style={{left:x*24-w*12,top:y*24-h*12,width:w*24,height:h*24,transform:`rotate(${rot}deg) scaleX(${flip ? -1 : 1})`,opacity,mixBlendMode:blend}}>
      {["portal","ohen","zare"].includes(source?resolveAnimation({...source,zap:true},assets[source.asset]):anim) && <img className={`map-dom-glow map-anim-${anim === "ohen" ? "ohen" : "zare"}`} src="/repo/11_Mapy/bojove/ovl/zar.webp" alt="" />}
      {source?<SourceArtwork object={source} asset={assets[source.asset]} src={src} className={`map-anim-${anim}`} style={{animationDelay:`${animationPhase(id)}s`,filter:directional.has(id)||!castsShadow(source,assets[source.asset])?"none":undefined}}/>:<img src={src} alt="" className={`map-anim-${anim}`} style={{animationDelay:`${animationPhase(id)}s`,filter:directional.has(id)||map.objekty?.some(o=>o.id===id&&!castsShadow(o,assets[o.asset]))?"none":undefined}} />}
    </div>;
  return <div ref={sceneRef} className="map-animated-scene" aria-hidden="true" style={viewportMaskStyle(visibilityMask,view,W,H,px)}><div className="map-scene-board" style={{
    width:W,height:H,transform:`translate(${view.x}px,${view.y}px) scale(${view.k*px/24})`,
  }}>
    <svg className="map-scene-static" width={W} height={H}>{raster?<StaticMapSurface name="terrain" revision={staticRevision} width={W} height={H}>{children}</StaticMapSurface>:children}</svg>
    {mask && waterBox && visible((waterBox.left+waterBox.width/2)/24,(waterBox.top+waterBox.height/2)/24,waterBox.width/24,waterBox.height/24) && <div className="map-dom-water" style={{inset:"auto",...waterBox,maskImage:mask,maskSize:"100% 100%"}} data-map-water><div style={{backgroundImage:`url(${FX}vlny-tiche.webp)`}} className="map-water-drift" /></div>}
    {terrain && map.mrizka.flatMap((row,y) => [...row].map((c,x) => {
      const override = overrides?.[x+","+y];
      if (illustration && override === undefined) return null;
      const key = terrainProp(override ?? c,map.podklad,x,y), asset = key && assets["gen2-"+key];
      if (!asset) return null;
      const anim = resolveAnimation({},asset);
      if (!anim) return null;
      const size = (override ?? c) === "T" ? 1.3 : 1;
      if(!visible(x+.5,y+.5,size,size))return null;
      return sprite(x+","+y,assetUrl(asset.src),anim,x+.5,y+.5,size,size);
    }))}
    {objects && flatObjects.length>0 && <svg className="map-scene-static" width={W} height={H} data-flat-props>
      {raster?<StaticMapSurface name="flat-props" revision={staticRevision} width={W} height={H}><MapObjectLayer map={{...map,objekty:flatObjects}} dm={dm} contactShadows={false}/></StaticMapSurface>:<MapObjectLayer map={{...map,objekty:flatObjects}} dm={dm} contactShadows={false}/>}
    </svg>}
    {routes && <svg className="map-scene-static" width={W} height={H}><MapRouteLayer map={map}/></svg>}
    {objects && <svg className="map-scene-static" width={W} height={H}><MapContactShadows plan={contactPlan} width={W} height={H}/></svg>}
    {details && <svg className="map-scene-static" width={W} height={H}>{raster?<StaticMapSurface name="grid-details" revision={staticRevision} width={W} height={H}>{details}</StaticMapSurface>:details}</svg>}
    {objects && [...(map.objekty || [])].sort((a,b) => (a.z ?? assets[a.asset]?.z ?? 0)-(b.z ?? assets[b.asset]?.z ?? 0)).map(o => {
      if (flatSceneObject(o,assets[o.asset]) || (o.dmOnly && !dm) || !visible(o.x,o.y,o.w,o.h)) return null;
      const asset = assets[o.asset], anim = resolveAnimation(o,asset);
      const src = asset ? assetUrl(assetSrc(asset, o.v)) : o.asset.startsWith("img:") ? "/repo/11_Mapy/bojove/"+o.asset.slice(4) : "";
      const opacity=(o.opacity ?? 1)*(o.dmOnly ? .55 : 1);
      const radius=Math.hypot(o.w,o.h)*12+48,left=o.x*24-radius,top=o.y*24-radius,size=radius*2;
      return src && resolveAnimation({...o,zap:true},asset) && toggleable(o,asset) ? sprite(o.id,src,anim,o.x,o.y,o.w,o.h,o.rot,o.flip,opacity,asset?.blend,o) : anim && src ? sprite(o.id,src,anim,o.x,o.y,o.w,o.h,o.rot,o.flip,opacity,asset?.blend)
        : <svg key={o.id} className="map-scene-static" width={size} height={size} viewBox={`${left} ${top} ${size} ${size}`} style={{left,top,mixBlendMode:asset?.blend}}><MapObjectLayer map={{...map,objekty:[o]}} dm={dm} contactShadows={false} contactPlan={contactPlan} /></svg>;
    })}
    <div className="map-scene-frame" />
    {lights && <MapAnimatedLights map={map} view={view} px={px} doors={doors} viewport={viewport} />}
  </div></div>;
});
