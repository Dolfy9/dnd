import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MapV2 } from "../model/mapV2";
import type { StavBoje } from "../types";
import { rasterizeAtmosphere } from "../model/atmosphereRaster";
import { fogMemoryBitmap, paintPlayerFog } from "../model/playerFog";
import { FogMemoryArtwork } from "./FogSurface";
import { useMapManifests } from "./MapV2Layers";
import { StaticRasterReady } from "./StaticMapSurface";
import {CameraContext,RasterViewport} from "./MapCamera";
import {rasterTiles,tileSvg,type RasterTile} from "../model/rasterTiles";
import {fogState,type Fog} from "../model/fog";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Fog image unavailable"));
    image.src = src;
  });
}

type FogProps={map:MapV2;S:Pick<StavBoje,"teren"|"dvere">;image?:string;base:string;view:{x:number;y:number;k:number};px:number;visible?:string;memory?:string;fog?:Fog};

export function PlayerFogCanvas(props:FogProps){
  const viewport=useContext(RasterViewport),camera=useContext(CameraContext);
  return viewport&&camera?<ViewportFog {...props}/>:<LegacyPlayerFogCanvas {...props}/>;
}

function ViewportFog({map,S,image,base,fog}:FogProps){
  const viewport=useContext(RasterViewport)!,camera=useContext(CameraContext)!,ready=useContext(StaticRasterReady),manifests=useMapManifests();
  const canvas=useRef<HTMLCanvasElement>(null),W=(map.mrizka[0]?.length || 1)*24,H=map.mrizka.length*24;
  const source=useMemo(()=>renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`}><FogMemoryArtwork map={map} S={S} image={image} base={base}/></svg>),[map,S.teren,S.dvere,image,base,manifests,W,H]);
  const tiles=rasterTiles(W,H,viewport),key=JSON.stringify(tiles);
  const [art,setArt]=useState<{source:string;coarse:HTMLCanvasElement;tiles:(RasterTile&{image:HTMLCanvasElement})[]}>();
  useEffect(()=>{
    if(!ready)return;
    let active=true;
    const load=async(svg:string,w:number,h:number,density:number,cap:number)=>{
      const url=await rasterizeAtmosphere(svg,w,h,density,cap);
      try{return fogMemoryBitmap(await loadImage(url));}finally{URL.revokeObjectURL(url);}
    };
    (async()=>{
      const coarse=art?.source===source?art.coarse:await load(source,W,H,1,1024),result=[];
      for(const tile of tiles){if(!active)return;result.push({...tile,image:await load(tileSvg(source,tile),tile.width,tile.height,tile.density,4096)});}
      if(active)setArt({source,coarse,tiles:result});
    })().catch(()=>{});
    return()=>{active=false;};
  },[source,key,ready]);
  const regions=useMemo(()=>{
    const live:number[][]=[],memory:number[][]=[];
    for(let y=0;y<map.mrizka.length;y++){
      for(let x=0;x<(map.mrizka[0]?.length || 0);){
        const state=fog?fogState(fog,x,y):"unknown",start=x++;
        while(x<(map.mrizka[0]?.length || 0)&&(fog?fogState(fog,x,y):"unknown")===state)x++;
        if(state==="visible")live.push([start,y,x-start]);else if(state==="memory")memory.push([start,y,x-start]);
      }
    }
    return {live,memory};
  },[fog,map.mrizka]);
  useLayoutEffect(()=>{
    const node=canvas.current!;let frame=0,last="";
    const draw=()=>{
      frame=0;const view=camera.current(),width=node.clientWidth,height=node.clientHeight,dpr=Math.min(2,window.devicePixelRatio || 1),revision=JSON.stringify([view,width,height,dpr]);
      if(last===revision)return;last=revision;
      node.width=Math.ceil(width*dpr);node.height=Math.ceil(height*dpr);
      const ctx=node.getContext("2d");if(!ctx){node.style.background="#11151d";return;}
      node.style.background="transparent";
      ctx.scale(dpr,dpr);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.fillStyle="#11151d";ctx.fillRect(0,0,width,height);
      const cell=viewport.px*view.k;
      if(art?.source===source){
        ctx.save();ctx.beginPath();for(const[x,y,w]of regions.memory)ctx.rect(view.x+x*cell,view.y+y*cell,w*cell,cell);ctx.clip();
        const left=Math.max(0,-view.x/cell*24),top=Math.max(0,-view.y/cell*24),right=Math.min(W,(width-view.x)/cell*24),bottom=Math.min(H,(height-view.y)/cell*24);
        const covered=art.tiles.length&&Math.min(...art.tiles.map(t=>t.x))<=left&&Math.min(...art.tiles.map(t=>t.y))<=top&&Math.max(...art.tiles.map(t=>t.x+t.width))>=right&&Math.max(...art.tiles.map(t=>t.y+t.height))>=bottom;
        if(!covered)ctx.drawImage(art.coarse,view.x,view.y,W/24*cell,H/24*cell);
        for(const tile of art.tiles)ctx.drawImage(tile.image,view.x+tile.x/24*cell,view.y+tile.y/24*cell,tile.width/24*cell,tile.height/24*cell);
        ctx.restore();
      }
      ctx.globalCompositeOperation="destination-out";
      for(const[x,y,w]of regions.live)ctx.fillRect(view.x+x*cell,view.y+y*cell,w*cell,cell);
      ctx.globalCompositeOperation="source-over";
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(draw);};
    draw();const unsubscribe=camera.subscribe(schedule),observer=new ResizeObserver(schedule);observer.observe(node);
    return()=>{unsubscribe();observer.disconnect();cancelAnimationFrame(frame);};
  },[camera,regions,art,source,viewport.px,W,H]);
  return <div data-player-fog-canvas data-fog-memory-ready={art?.source===source} style={{position:"absolute",inset:0,pointerEvents:"none",contain:"strict",willChange:"transform"}}><canvas ref={canvas} style={{width:"100%",height:"100%",display:"block",background:"#11151d"}}/></div>;
}

function LegacyPlayerFogCanvas({map, S, image, base, view, px, visible, memory}: {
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
