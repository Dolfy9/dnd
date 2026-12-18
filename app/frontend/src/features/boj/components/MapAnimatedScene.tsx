import { memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {CameraContext} from "./MapCamera";
import type { MapV2 } from "../model/mapV2";
import type { StavBoje } from "../types";
import { type AssetEntry } from "../../mapeditor/assets/manifest";
import { terrainProp } from "../model/terrainArt";
import {waterMask,waterPatches} from "../model/waterArtwork";
export {waterBounds,waterMask,waterPatches} from "../model/waterArtwork";
import {WaterSurface} from "./WaterSurface";
import {waterReflections} from "../model/waterReflections";
import { MapObjectLayer, useMapManifests } from "./MapV2Layers";
import { animationPhase,FX, resolveAnimation, viewportMaskStyle } from "./MapMotion";
import {contactShadowPlan,ContactShadowArtwork,MapContactShadows} from "./MapContactShadows";
import {MapRouteLayer} from "./MapRouteLayer";
import type {MapObject} from "../model/mapV2";
import {StaticMapSurface} from "./StaticMapSurface";
import {objectFx,staticFxObjects,type FxSprite} from "../model/animatedFx";
import {AnimatedFxCanvas} from "./AnimatedFxCanvas";
import {visualLights} from "./MapAtmoLayers";
import {lightBlockers,visibilityPolygon} from "../model/lightGeometry";
import {mapWalls} from "../model/mapRoutes";

export const flatSceneObject = (o:MapObject,a?:AssetEntry) => (o.z ?? a?.z ?? 0)<0 && o.stin===false && o.anim===false && !a?.blend && !(o.light ?? a?.light)?.intenzita && !(o.light ?? a?.light)?.bright && !(o.light ?? a?.light)?.dim;
export function sceneObjectVisible(x:number,y:number,w:number,h:number,view:{x:number;y:number;k:number},px:number,viewport?:{width:number;height:number}) {
  if(!viewport)return true;
  const scale=view.k*px/24,r=Math.hypot(w,h)*24*.8+48;
  return (x*24+r)*scale+view.x>0 && (y*24+r)*scale+view.y>0 && (x*24-r)*scale+view.x<viewport.width && (y*24-r)*scale+view.y<viewport.height;
}
export const MapAnimatedScene = memo(function MapAnimatedScene({ map, view, px = 24, children, details, dm, terrain = true, objects = true, lights = true, routes = true, illustration = false, overrides, doors, visibilityMask, raster = false }: {
  map: MapV2; view: {x:number;y:number;k:number}; px?: number; children: ReactNode; details?: ReactNode; dm?: boolean;
  terrain?: boolean; objects?: boolean; lights?: boolean; routes?:boolean; illustration?: boolean; overrides?: StavBoje["teren"]; doors?:Record<string,boolean>; visibilityMask?: string; raster?: boolean;
}) {
  const { assets, textures } = useMapManifests();
  const camera=useContext(CameraContext);
  const sceneRef=useRef<HTMLDivElement>(null);
  const [viewport,setViewport]=useState<{width:number;height:number}>();
  useEffect(()=>{const node=sceneRef.current;if(!node)return;const observer=new ResizeObserver(()=>setViewport({width:node.clientWidth,height:node.clientHeight}));observer.observe(node);return()=>observer.disconnect();},[]);
  const bases=useMemo(()=>staticFxObjects(map,assets),[map.objekty,assets]);
  const terrainObjects=useMemo(()=>terrain?map.mrizka.flatMap((row,y)=>[...row].flatMap((c,x)=>{
    const override=overrides?.[x+","+y];if(illustration&&override===undefined)return [];
    const key=terrainProp(override ?? c,map.podklad,x,y),a=key&&assets["gen2-"+key];
    if(!a||!resolveAnimation({},a))return [];
    const size=(override ?? c)==="T"?1.3:1;
    return [{id:`terrain-${x},${y}`,asset:a.id,x:x+.5,y:y+.5,w:size,h:size}];
  })):[],[terrain,map.mrizka,map.podklad,overrides,illustration,assets]);
  const effects=useMemo(()=>{
    const result:FxSprite[]=[...objectFx(objects?map.objekty || []:[],assets,dm),...objectFx(terrainObjects,assets,dm)];
    const reflections=lights?waterReflections(map,assets,doors):[];
    if(!illustration)for(const b of waterPatches(map))result.push({id:`water-${b.left},${b.top}`,kind:"water",src:FX+"vlny-tiche.webp",mask:waterMask(map,b).slice(5,-2),x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height,rot:0,flip:false,opacity:1,phase:0,on:true,replace:false,reflections});
    if(lights){const walls=lightBlockers(mapWalls(map),doors),sources=[...(map.objekty || []),...(map.svetla || [])];
      const onMap={...map,objekty:map.objekty?.map(o=>({...o,zap:true})),svetla:map.svetla?.map(l=>({...l,zap:true}))};
      for(const l of visualLights(onMap,assets))if(l.efekt!=="zadny"&&l.radius>0&&l.intenzita>0){
        const localClip:[number,number][]|undefined=l.tvar==="kuzel"?[[0,0],...Array.from({length:17},(_,i):[number,number]=>{const angle=(-l.sirka/2+l.sirka*i/16)*Math.PI/180;return [Math.cos(angle)*l.radius,Math.sin(angle)*l.radius];})]:undefined;
        result.push({id:`light-${l.id}`,kind:"light",src:"",x:l.x*24,y:l.y*24,w:l.radius*2+(l.tvar==="pruh"?l.delka*24:0),h:l.radius*2,rot:l.smer*Math.PI/180,flip:false,opacity:l.intenzita,color:l.color,phase:animationPhase(l.id),on:sources.find(s=>s.id===l.id)?.zap!==false,replace:false,localClip,clip:walls.length?visibilityPolygon([l.x,l.y],walls,map.mrizka[0]?.length || 1,map.mrizka.length):undefined});
      }
    }
    return result;
  },[map,assets,objects,terrainObjects,dm,lights,doors,illustration]);
  const W = (map.mrizka[0]?.length || 1)*24, H = map.mrizka.length*24;
  const staticRevision=useMemo(()=>JSON.stringify([map,overrides,doors,illustration,dm,assets,textures]),[map,overrides,doors,illustration,dm,assets,textures]);
  const animatedBases=useMemo(()=>bases.filter((_,i)=>!!resolveAnimation({...map.objekty![i],zap:true},assets[map.objekty![i].asset])),[bases,map.objekty,assets]);
  const baseIds=useMemo(()=>new Set(animatedBases.map(o=>o.id)),[animatedBases]);
  const flatObjects=useMemo(()=>bases.filter(o=>!baseIds.has(o.id)&&flatSceneObject(o,assets[o.asset])),[bases,assets,baseIds]);
  const contactPlan=useMemo(()=>contactShadowPlan(map,assets,doors),[map,assets,doors]);
  const visible = (x:number,y:number,w:number,h:number) => !!camera || sceneObjectVisible(x,y,w,h,view,px,viewport);
  if(raster)return <div ref={sceneRef} className="map-animated-scene" aria-hidden="true" style={viewportMaskStyle(visibilityMask,view,W,H,px)}>
    <div className="map-scene-board" style={{width:W,height:H,transform:`translate(${view.x}px,${view.y}px) scale(${view.k*px/24})`}}>
      <svg className="map-scene-static" width={W} height={H}><StaticMapSurface crossfade name="scene" revision={staticRevision} width={W} height={H}>
        {children}
        {terrain&&<WaterSurface map={map} texture={textures["kat-water-deep"]} ledgeTexture={textures["kat-rock-ledge"]}/>}
        {terrainObjects.length>0&&<MapObjectLayer map={{...map,objekty:terrainObjects.map(o=>({...o,anim:false}))}} dm={dm} contactShadows={false}/>}
        {routes&&<MapRouteLayer map={map}/>}
        {objects&&<ContactShadowArtwork plan={contactPlan} width={W} height={H}/>}
        {details}
        {objects&&<MapObjectLayer map={{...map,objekty:bases}} dm={dm} contactShadows={false} contactPlan={contactPlan}/>}
      </StaticMapSurface></svg><div className="map-scene-frame"/>
    </div><AnimatedFxCanvas effects={effects} view={view} px={px}/>
  </div>;
  return <div ref={sceneRef} className="map-animated-scene" aria-hidden="true" style={viewportMaskStyle(visibilityMask,view,W,H,px)}><div className="map-scene-board" style={{
    width:W,height:H,transform:`translate(${view.x}px,${view.y}px) scale(${view.k*px/24})`,
  }}>
    <svg className="map-scene-static" width={W} height={H}>{raster?<StaticMapSurface name="terrain" revision={staticRevision} width={W} height={H}>{children}{terrain&&<WaterSurface map={map} texture={textures["kat-water-deep"]} ledgeTexture={textures["kat-rock-ledge"]}/>}</StaticMapSurface>:<>{children}{terrain&&<WaterSurface map={map} texture={textures["kat-water-deep"]} ledgeTexture={textures["kat-rock-ledge"]}/>}</>}</svg>
    {terrainObjects.length>0&&<svg className="map-scene-static" width={W} height={H}><StaticMapSurface name="terrain-fx-base" revision={staticRevision} width={W} height={H}><MapObjectLayer map={{...map,objekty:terrainObjects.map(o=>({...o,anim:false}))}} dm={dm} contactShadows={false}/></StaticMapSurface></svg>}
    {objects && flatObjects.length>0 && <svg className="map-scene-static" width={W} height={H} data-flat-props>
      {raster?<StaticMapSurface name="flat-props" revision={staticRevision} width={W} height={H}><MapObjectLayer map={{...map,objekty:flatObjects}} dm={dm} contactShadows={false}/></StaticMapSurface>:<MapObjectLayer map={{...map,objekty:flatObjects}} dm={dm} contactShadows={false}/>}
    </svg>}
    {routes && <svg className="map-scene-static" width={W} height={H}><MapRouteLayer map={map}/></svg>}
    {objects && <svg className="map-scene-static" width={W} height={H}><MapContactShadows plan={contactPlan} width={W} height={H}/></svg>}
    {details && <svg className="map-scene-static" width={W} height={H}>{raster?<StaticMapSurface name="grid-details" revision={staticRevision} width={W} height={H}>{details}</StaticMapSurface>:details}</svg>}
    {objects&&animatedBases.length>0&&<svg className="map-scene-static" width={W} height={H} data-fx-bases>{raster?<StaticMapSurface name="fx-bases" revision={staticRevision} width={W} height={H}><MapObjectLayer map={{...map,objekty:animatedBases}} dm={dm} contactShadows={false} contactPlan={contactPlan}/></StaticMapSurface>:<MapObjectLayer map={{...map,objekty:animatedBases}} dm={dm} contactShadows={false} contactPlan={contactPlan}/>}</svg>}
    {objects && [...bases].sort((a,b) => (a.z ?? assets[a.asset]?.z ?? 0)-(b.z ?? assets[b.asset]?.z ?? 0)).map(o => {
      if(baseIds.has(o.id))return null;
      if (flatSceneObject(o,assets[o.asset]) || (o.dmOnly && !dm) || !visible(o.x,o.y,o.w,o.h)) return null;
      const asset = assets[o.asset];
      const radius=Math.hypot(o.w,o.h)*12+48,left=o.x*24-radius,top=o.y*24-radius,size=radius*2;
      return <svg key={o.id} className="map-scene-static" width={size} height={size} viewBox={`${left} ${top} ${size} ${size}`} style={{left,top,mixBlendMode:asset?.blend}}><MapObjectLayer map={{...map,objekty:[o]}} dm={dm} contactShadows={false} contactPlan={contactPlan} /></svg>;
    })}
    <div className="map-scene-frame" />
  </div><AnimatedFxCanvas effects={effects} view={view} px={px}/></div>;
});
