import {useId,useMemo} from "react";
import type {MapV2} from "../model/mapV2";
import {waterMask} from "../model/waterArtwork";
import {assetUrl,type TextureEntry} from "../../mapeditor/assets/manifest";

export function WaterDiffuseMask({id,map}:{id:string;map:MapV2}){
  const src=useMemo(()=>waterMask(map),[map]);
  const W=(map.mrizka[0]?.length||1)*24,H=map.mrizka.length*24;
  return <mask id={id} data-water-diffuse-mask maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
    <rect width={W} height={H} fill="white"/>
    {src&&<image href={src.slice(5,-2)} width={W} height={H} filter={`url(#${id}black)`}/>}
    <filter id={id+"black"} colorInterpolationFilters="sRGB"><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .94 0"/></filter>
  </mask>;
}

export function WaterSurface({map,texture,ledgeTexture}:{map:MapV2;texture?:TextureEntry;ledgeTexture?:TextureEntry}){
  const uid=useId().replace(/:/g,""),src=useMemo(()=>waterMask(map),[map]);
  if(!src)return null;
  const W=(map.mrizka[0]?.length||1)*24,H=map.mrizka.length*24;
  const crypt=map.id==="katakomby-bezejmennych";
  return <g data-water-surface pointerEvents="none">
    <defs>
      <image id={uid+"shape"} href={src.slice(5,-2)} width={W} height={H}/>
      {texture&&<pattern id={uid+"texture"} patternUnits="userSpaceOnUse" width={texture.cells*24} height={texture.cells*24}><image href={assetUrl(texture.src)} width={texture.cells*24} height={texture.cells*24}/></pattern>}
      {ledgeTexture&&<pattern id={uid+"rock"} patternUnits="userSpaceOnUse" width={ledgeTexture.cells*24} height={ledgeTexture.cells*24}><image href={assetUrl(ledgeTexture.src)} width={ledgeTexture.cells*24} height={ledgeTexture.cells*24}/></pattern>}
      <filter id={uid+"wet"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="dilate" radius="5"/><feComposite in2="SourceGraphic" operator="out"/><feGaussianBlur stdDeviation="1.7"/></filter>
      <filter id={uid+"edge"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="erode" radius="2.2" result="inside"/><feComposite in="SourceGraphic" in2="inside" operator="out"/><feGaussianBlur stdDeviation=".8"/></filter>
      <filter id={uid+"ledge"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="dilate" radius="4.5"/><feComposite in2="SourceGraphic" operator="out"/></filter>
      <filter id={uid+"depth"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="erode" radius="14"/><feGaussianBlur stdDeviation="10"/></filter>
      <filter id={uid+"shallows"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="erode" radius="19" result="inside"/><feComposite in="SourceGraphic" in2="inside" operator="out"/><feGaussianBlur stdDeviation="5"/></filter>
      <filter id={uid+"exposure"} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncR type="linear" slope={crypt?2.25:2.5} intercept=".035"/><feFuncG type="linear" slope={crypt?2.35:2.7} intercept=".055"/><feFuncB type="linear" slope={crypt?2.5:2.8} intercept=".065"/></feComponentTransfer></filter>
      {["base","wet","edge","depth","shallows","ledge"].map(type=><mask key={type} id={uid+type+"mask"} style={{maskType:"alpha"}} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}><use href={"#"+uid+"shape"} filter={type==="base"?undefined:`url(#${uid+type})`}/></mask>)}
    </defs>
    <rect width={W} height={H} fill="#050f17" opacity={.6} mask={`url(#${uid}wetmask)`}/>
    <rect width={W} height={H} fill={ledgeTexture?`url(#${uid}rock)`:"#62746e"} opacity={.85} mask={`url(#${uid}ledgemask)`}/>
    <g mask={`url(#${uid}basemask)`}>
      <rect width={W} height={H} fill={texture?`url(#${uid}texture)`:"#12323c"} filter={`url(#${uid}exposure)`}/>
      <rect width={W} height={H} fill="#030e23" opacity={crypt?.16:.12} mask={`url(#${uid}depthmask)`}/>
      <rect width={W} height={H} fill={crypt?"#60948f":"#52b8a7"} opacity={crypt?.36:.48} mask={`url(#${uid}shallowsmask)`}/>
      <rect width={W} height={H} fill="#a2c7c8" opacity={.48} mask={`url(#${uid}edgemask)`}/>
    </g>
  </g>;
}
