import {useId,useMemo} from "react";
import type {MapV2} from "../model/mapV2";
import {elevationBands,elevationShadow} from "../model/elevationArtwork";
import {assetUrl,type TextureEntry,type AssetEntry} from "../../mapeditor/assets/manifest";
import {waterMask} from "../model/waterArtwork";

export function ElevationArtwork({map,texture,assets={}}:{map:MapV2;texture?:TextureEntry;assets?:Record<string,AssetEntry>}){
  const uid=useId().replace(/:/g,""),bands=useMemo(()=>elevationBands(map),[map.vyska]),water=useMemo(()=>waterMask(map),[map]);
  if(!bands.length)return null;
  const W=(map.mrizka[0]?.length||1)*24,H=map.mrizka.length*24;
  const entries=Object.keys(map.vyska||{}).map(k=>k.split(",").map(Number));
  const x=entries.reduce((s,p)=>s+p[0],0)/entries.length,y=entries.reduce((s,p)=>s+p[1],0)/entries.length;
  return <g data-elevation-artwork pointerEvents="none">
    <defs>
      {texture&&<pattern id={uid+"rock"} width={texture.cells*24} height={texture.cells*24} patternUnits="userSpaceOnUse"><image href={assetUrl(texture.src)} width={texture.cells*24} height={texture.cells*24}/></pattern>}
      <filter id={uid+"soft"} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2"/></filter>
      {water&&<><filter id={uid+"watercut"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="dilate" radius="24"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/></filter><mask id={uid+"dryledges"} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}><rect width={W} height={H} fill="white"/><image href={water.slice(5,-2)} width={W} height={H} filter={`url(#${uid}watercut)`}/></mask></>}
      <mask id={uid+"stairs"} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
        <rect width={W} height={H} fill="white"/>
        {map.mrizka.flatMap((row,y)=>[...row].flatMap((c,x)=>c==="S"?[<rect key={`${x},${y}`} x={x*24-2} y={y*24-2} width={28} height={28} fill="black"/>]:[]))}
        {(map.objekty||[]).filter(o=>/schod|stair/.test(o.asset)).map(o=><rect key={o.id} x={(o.x-o.w/2)*24} y={(o.y-o.h/2)*24} width={o.w*24} height={o.h*24} transform={`rotate(${o.rot||0} ${o.x*24} ${o.y*24})`} fill="black"/>)}
      </mask>
    </defs>
    <g mask={`url(#${uid}stairs)`}>{bands.map((b,i)=>{
      const id=uid+i,sunken=b.height<0,band=Math.min(11,3+Math.sqrt(b.difference)*1.5),shadow=elevationShadow(map,x,y,b.difference,assets);
      return <g key={i} data-elevation-height={b.height} mask={sunken&&water?`url(#${uid}dryledges)`:undefined}>
        <defs>
          <path id={id+"shape"} d={b.path} fillRule="evenodd"/>
          <clipPath id={id+"inside"}><use href={"#"+id+"shape"} clipRule="evenodd"/></clipPath>
          <mask id={id+"outside"} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}><rect width={W} height={H} fill="white"/><use href={"#"+id+"shape"} fill="black"/></mask>
        </defs>
        {!sunken&&<g mask={`url(#${id}outside)`}><use href={"#"+id+"shape"} fill="#060c13" opacity={.5} transform={`translate(${shadow.dx} ${shadow.dy})`} filter={`url(#${uid}soft)`}/></g>}
        {sunken&&<use href={"#"+id+"shape"} fill="#102439" opacity={Math.min(.36,.07+b.difference*.012)}/>}
        <g clipPath={`url(#${id}inside)`}>
          <use href={"#"+id+"shape"} fill="none" stroke={texture?`url(#${uid}rock)`:"#68655a"} strokeWidth={band*2} strokeLinejoin="round"/>
          <use href={"#"+id+"shape"} fill="none" stroke="#050c16" strokeWidth={sunken?band*1.5:1.8} opacity={sunken?.8:.5} filter={sunken?`url(#${uid}soft)`:undefined}/>
          {!sunken&&<use href={"#"+id+"shape"} fill="none" stroke="#ddd0a5" strokeWidth={1.6} opacity={.55} transform={`translate(${-shadow.dx*.12} ${-shadow.dy*.12})`}/>}
        </g>
      </g>;
    })}</g>
  </g>;
}

export function ElevationLabels({map,px=24}:{map:MapV2;px?:number}){
  return <g data-elevation-labels pointerEvents="none">{Object.entries(map.vyska||{}).filter(([,v])=>Number.isFinite(v)&&v!==0).map(([k,v])=>{
    const [x,y]=k.split(",").map(Number);return <text key={k} x={(x+.12)*px} y={(y+.3)*px} fontSize={px*.24} fill="#f8fafc" stroke="#000a" strokeWidth={1} style={{paintOrder:"stroke"}}>{v>0?`+${v}`:v} ft</text>;
  })}</g>;
}
