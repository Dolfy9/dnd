import { createContext, memo, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rasterizeAtmosphere } from "../model/atmosphereRaster";
import {RasterViewport} from "./MapCamera";
import {rasterTiles,tileSvg,type RasterTile} from "../model/rasterTiles";

let queue: Promise<unknown> = Promise.resolve();
export const StaticRasterReady = createContext(true);

const LegacyStaticMapSurface = memo(function LegacyStaticMapSurface({ revision, width, height, children, name }: {
  revision: string; width: number; height: number; children: ReactNode; name: string;
}) {
  const source = useMemo(() => renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>{children}</svg>), [revision, width, height]);
  const [bitmap, setBitmap] = useState<{ source: string; url: string }>();
  const ready = useContext(StaticRasterReady);
  useEffect(() => {
    if (!ready) return;
    let active = true, owned: string | undefined;
    const task=queue.then(()=>active?rasterizeAtmosphere(source, width, height, 1, ["grid-details","flat-props"].includes(name)?2048:1024):undefined);
    queue=task.catch(()=>{});
    task.then(url => {
      if(!url)return;
      if (!active) { URL.revokeObjectURL(url); return; }
      owned = url; setBitmap({ source, url });
    }).catch(() => {});
    return () => { active = false; if (owned) URL.revokeObjectURL(owned); };
  }, [source, width, height, ready]);
  return <g data-static-surface={name} data-surface-baked={bitmap?.source === source}>
    {bitmap?.source === source ? <image href={bitmap.url} width={width} height={height} preserveAspectRatio="none" /> : children}
  </g>;
});

export const StaticMapSurface=memo(function StaticMapSurface(props:{revision:string;width:number;height:number;children:ReactNode;name:string;priority?:boolean;quality?:number;crossfade?:boolean;onReady?:(ready:boolean)=>void}){
  const viewport=useContext(RasterViewport);
  return viewport?<ViewportSurface {...props}/>:<LegacyStaticMapSurface {...props}/>;
});

function ViewportSurface({revision,width,height,children,name,priority=false,quality=1,crossfade=false,onReady}:{revision:string;width:number;height:number;children:ReactNode;name:string;priority?:boolean;quality?:number;crossfade?:boolean;onReady?:(ready:boolean)=>void}){
  const viewport=useContext(RasterViewport)!,ready=useContext(StaticRasterReady);
  const source=useMemo(()=>renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>{children}</svg>),[revision,width,height]);
  const tiles=rasterTiles(width,height,viewport,quality),key=JSON.stringify(tiles);
  const [bitmap,setBitmap]=useState<{source:string;key:string;tiles:(RasterTile & {url:string})[]}>();
  const [leaving,setLeaving]=useState<typeof bitmap>();
  const urls=useRef(new Set<string>());
  const mask=useId().replace(/:/g,"");
  useEffect(()=>()=>{urls.current.forEach(url=>URL.revokeObjectURL(url));},[]);
  useEffect(()=>{
    if(!leaving)return;
    const timer=setTimeout(()=>setLeaving(undefined),450);
    return()=>{clearTimeout(timer);leaving.tiles.forEach(t=>{URL.revokeObjectURL(t.url);urls.current.delete(t.url);});};
  },[leaving]);
  useEffect(()=>{
    if(!ready&&!priority)return;
    let active=true;const pending:string[]=[];
    const task=queue.then(async()=>{
      const result=[];
      for(const tile of tiles){if(!active)return;const url=await rasterizeAtmosphere(tileSvg(source,tile),tile.width,tile.height,tile.density,4096);pending.push(url);result.push({...tile,url});}
      return result;
    });
    queue=task.catch(()=>{});
    task.then(result=>{
      if(!result){pending.forEach(url=>URL.revokeObjectURL(url));return;}
      if(!active){pending.forEach(url=>URL.revokeObjectURL(url));return;}
      const fade=crossfade&&bitmap&&bitmap.source!==source;
      if(fade){setLeaving(bitmap);pending.forEach(url=>urls.current.add(url));}
      else{urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current=new Set(pending);setLeaving(undefined);}
      setBitmap({source,key,tiles:result});onReady?.(true);
    }).catch(()=>{pending.forEach(url=>URL.revokeObjectURL(url));if(active)onReady?.(true);});
    return()=>{active=false;};
  },[source,key,ready,priority,crossfade]);
  const shown=bitmap&&(crossfade||bitmap.source===source)?bitmap:undefined;
  const patch=shown?.tiles.length?{left:Math.min(...shown.tiles.map(t=>t.x)),top:Math.min(...shown.tiles.map(t=>t.y)),right:Math.max(...shown.tiles.map(t=>t.x+t.width)),bottom:Math.max(...shown.tiles.map(t=>t.y+t.height))}:undefined;
  return <g data-raster-tiles={name} data-raster-ready={bitmap?.source===source&&bitmap.key===key}>
    <defs><clipPath id={mask}><path clipRule="evenodd" d={`M0 0H${width}V${height}H0Z${patch?`M${patch.left} ${patch.top}H${patch.right}V${patch.bottom}H${patch.left}Z`:""}`}/></clipPath></defs>
    <g clipPath={`url(#${mask})`}><StaticRasterReady.Provider value={ready||priority}><LegacyStaticMapSurface name={name} revision={revision} width={width} height={height}>{children}</LegacyStaticMapSurface></StaticRasterReady.Provider></g>
    {shown?.tiles.map((tile,i)=><image key={i} href={tile.url} x={tile.x} y={tile.y} width={tile.width} height={tile.height} preserveAspectRatio="none"/>)}
    {leaving&&<g key={leaving.source} className="source-raster-leave" data-scene-crossfade>{leaving.tiles.map((tile,i)=><image key={i} href={tile.url} x={tile.x} y={tile.y} width={tile.width} height={tile.height} preserveAspectRatio="none"/>)}</g>}</g>;
}
