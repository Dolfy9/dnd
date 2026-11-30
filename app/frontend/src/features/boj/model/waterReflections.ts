import type {MapV2} from "./mapV2";
import type {AssetEntry} from "../../mapeditor/assets/manifest";
import {objectLights} from "./sourceState";
import {lightBlockers,visibilityPolygon} from "./lightGeometry";
import {mapWalls} from "./mapRoutes";
import {waterBounds} from "./waterArtwork";

export type WaterReflection={x:number;y:number;radius:number;color:string;opacity:number;clip?:[number,number][]};
export function waterReflections(map:MapV2,assets:Record<string,AssetEntry>,doors?:Record<string,boolean>):WaterReflection[]{
  const bounds=waterBounds(map);if(!bounds)return [];
  const blockers=lightBlockers(mapWalls(map),doors);
  return [...(map.svetla||[]).filter(l=>l.bright>0||l.efekt&&l.efekt!=="zadny"),...objectLights(map,assets)].filter(l=>l.zap!==false&&l.intenzita!==0).flatMap(l=>{
    const radius=(l.bright+l.dim)*24/5,x=l.x*24,y=l.y*24;
    if(![x,y,radius].every(Number.isFinite)||radius<=0||x+radius<bounds.left||y+radius<bounds.top||x-radius>bounds.left+bounds.width||y-radius>bounds.top+bounds.height)return [];
    const inset=Math.min(24,bounds.width/4,bounds.height/4),rx=Math.max(bounds.left+inset,Math.min(bounds.left+bounds.width-inset,x)),ry=Math.max(bounds.top+inset,Math.min(bounds.top+bounds.height-inset,y));
    const falloff=Math.max(0,1-Math.hypot(rx-x,ry-y)/radius);
    return [{x:rx,y:ry,radius,color:/^#[\da-f]{6}$/i.test(l.color||"")?l.color!:"#ffcc8c",opacity:Math.min(1,l.intenzita??1)*falloff,clip:l.stiny!==false&&blockers.length?visibilityPolygon([l.x,l.y],blockers,map.mrizka[0]?.length||1,map.mrizka.length):undefined}];
  });
}
