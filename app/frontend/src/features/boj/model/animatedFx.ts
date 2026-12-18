import type {MapV2,MapObject} from "./mapV2";
import {assetSrc,assetUrl,type AssetEntry} from "../../mapeditor/assets/manifest";
import {animationPhase,resolveAnimation} from "../components/MapMotion";
import {toggleable} from "./sourceState";
import type {WaterReflection} from "./waterReflections";

export type FxSprite={id:string;kind:string;src:string;x:number;y:number;w:number;h:number;rot:number;flip:boolean;opacity:number;phase:number;on:boolean;replace:boolean;color?:string;blend?:AssetEntry["blend"];clip?:[number,number][];localClip?:[number,number][];mask?:string;reflections?:WaterReflection[]};
export function objectFx(objects:MapObject[],assets:Record<string,AssetEntry>,dm=false):FxSprite[]{
  return [...objects].sort((a,b)=>(a.z ?? assets[a.asset]?.z ?? 0)-(b.z ?? assets[b.asset]?.z ?? 0)).flatMap(o=>{
    const a=assets[o.asset],kind=resolveAnimation({...o,zap:true},a);
    if(!kind || o.dmOnly&&!dm || ![o.x,o.y,o.w,o.h].every(Number.isFinite) || o.w<=0 || o.h<=0)return [];
    const src=a?assetUrl(assetSrc(a,o.v)):o.asset.startsWith("img:")?"/repo/11_Mapy/bojove/"+o.asset.slice(4):"";
    return src?[{id:o.id,kind,src,x:o.x*24,y:o.y*24,w:o.w*24,h:o.h*24,rot:(o.rot || 0)*Math.PI/180,flip:!!o.flip,
      opacity:(o.opacity ?? 1)*(o.dmOnly ? .55 : 1),phase:animationPhase(o.id),on:o.zap!==false,replace:toggleable(o,a),blend:a?.blend,color:kind==="portal"?"#a18ae8":kind==="ohen"?"#efb673":undefined}]:[];
  });
}
export function fxVisible(f:FxSprite,v:{x:number;y:number;k:number},px:number,width:number,height:number){
  const scale=v.k*px/24,r=Math.hypot(f.w,f.h)*.8+24;
  return (f.x+r)*scale+v.x>0&&(f.y+r)*scale+v.y>0&&(f.x-r)*scale+v.x<width&&(f.y-r)*scale+v.y<height;
}
export function fxPose(f:FxSprite,seconds:number){
  if(f.kind==="water")return {scale:1,rotation:0,opacity:1,dx:0};
  const t=seconds+f.phase,wave=Math.sin(t*2.3),flame=f.kind==="ohen",portal=f.kind==="portal",steady=flame||f.kind==="zare";
  return {scale:steady?1:1+Math.sin(t*.8)*.015,rotation:f.rot+(portal?t*Math.PI/16:f.kind==="vitr"?wave*.025:0),
    opacity:steady?(f.replace?1:.3):f.kind==="light"?.7+wave*.25:f.replace?.92+wave*.08:.16+(wave+1)*.1,
    dx:["mlha","duse","prach"].includes(f.kind)?Math.sin(t*.3)*f.w*.035:0};
}
export function fxCanvasSize(width:number,height:number,dpr:number){
  const density=Math.max(1,Math.min(2,Number.isFinite(dpr)?dpr:1));
  return {width:Math.max(1,Math.ceil(width*density)),height:Math.max(1,Math.ceil(height*density)),density};
}
export function fxEnabled(hidden:boolean,reduced:boolean,enabled:boolean){return !hidden&&!reduced&&enabled;}
export function staticFxObjects(map:MapV2,assets:Record<string,AssetEntry>){
  return (map.objekty || []).map(o=>resolveAnimation({...o,zap:true},assets[o.asset])?{...o,anim:false as const,zap:toggleable(o,assets[o.asset])?false:o.zap}:o);
}
