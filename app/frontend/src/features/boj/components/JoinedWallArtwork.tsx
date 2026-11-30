import {useId,useMemo} from "react";
import type {MapV2} from "../model/mapV2";
import type {TextureEntry} from "../../mapeditor/assets/manifest";
import {assetUrl} from "../../mapeditor/assets/manifest";
import {wallArtwork} from "../model/wallArtwork";

export function JoinedWallArtwork({map,texture}:{map:MapV2;texture?:TextureEntry}){
  const uid=useId().replace(/:/g,""),width=(map.mrizka[0]?.length || 1)*24,height=map.mrizka.length*24;
  const shapes=useMemo(()=>["wall","half"].map(type=>({
    ...wallArtwork(map.steny || [],type as "wall"|"half"),width:type==="half"?7.5:map.podklad==="krypta"?16:12,
  })),[map.steny,map.podklad]);
  if(!shapes.some(s=>s.path))return null;
  const tile=(texture?.cells || 4)*24;
  const crypt=map.podklad==="krypta";
  return <g data-joined-walls>
    <defs>
      <g id={uid+"shape"}>{shapes.map((s,i)=><g key={i}>
        <path d={s.path} fill="none" stroke="currentColor" strokeWidth={s.width} strokeLinejoin={crypt?"miter":"round"} strokeMiterlimit={2} strokeLinecap="butt"/>
        {s.junctions.map(([x,y],j)=><circle key={j} cx={x} cy={y} r={s.width/2} fill="currentColor"/>)}
      </g>)}</g>
      <mask id={uid+"mask"} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}><use href={"#"+uid+"shape"} color="white"/></mask>
      {texture&&<pattern id={uid+"masonry"} width={tile} height={tile} patternUnits="userSpaceOnUse"><image href={assetUrl(texture.src)} width={tile} height={tile} preserveAspectRatio="xMidYMid slice"/></pattern>}
      <filter id={uid+"ao"} x="-10%" y="-10%" width="120%" height="120%">{crypt&&<feMorphology operator="dilate" radius="2.4"/>}<feGaussianBlur stdDeviation={crypt?1.7:2.5}/></filter>
      <filter id={uid+"tone"} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values=".58 0 0 0 .012  0 .66 0 0 .023  0 0 .8 0 .04  0 0 0 1 0"/></filter>
      <filter id={uid+"border"} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="dilate" radius=".8"/></filter>
      <filter id={uid+"bevel"} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation={crypt?.2:.45} result="soft"/>
        <feOffset in="soft" dx={crypt?1.2:.8} dy={crypt?1.5:1} result="lower"/>
        <feComposite in="SourceAlpha" in2="lower" operator="out" result="top"/>
        <feFlood floodColor={crypt?"#c4d5db":"#d9ccb0"} floodOpacity={crypt?".85":".3"} result="light"/>
        <feComposite in="light" in2="top" operator="in" result="highlight"/>
        <feOffset in="soft" dx="-1" dy="-1.2" result="upper"/>
        <feComposite in="SourceAlpha" in2="upper" operator="out" result="bottom"/>
        <feFlood floodColor="#080b0d" floodOpacity=".65" result="dark"/>
        <feComposite in="dark" in2="bottom" operator="in" result="shadow"/>
        <feMerge><feMergeNode in="highlight"/><feMergeNode in="shadow"/></feMerge>
      </filter>
    </defs>
    <use data-wall-ao href={"#"+uid+"shape"} color={crypt?"#03070d":"#070a0c"} opacity={crypt?.92:.65} filter={`url(#${uid}ao)`}/>
    <use href={"#"+uid+"shape"} color="#1b1c1b" filter={`url(#${uid}border)`}/>
    <rect data-wall-texture width={width} height={height} fill={texture?`url(#${uid}masonry)`:"#595953"} mask={`url(#${uid}mask)`} filter={crypt?`url(#${uid}tone)`:undefined}/>
    <use data-wall-bevel href={"#"+uid+"shape"} filter={`url(#${uid}bevel)`}/>
  </g>;
}
