import {createContext,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";

export type CameraView={x:number;y:number;k:number};

/** Viditelný výřez mapy v buňkových jednotkách (střed + šířka/výška v buňkách). */
export interface CameraRect{cx:number;cy:number;w:number;h:number}

/** view (px transform) → viditelný obdélník v buňkách. */
export function rectFromView(view:CameraView,containerW:number,containerH:number,px:number):CameraRect{
  const w=containerW/(view.k*px),h=containerH/(view.k*px);
  return {cx:(containerW/2-view.x)/(view.k*px),cy:(containerH/2-view.y)/(view.k*px),w,h};
}

/** Obdélník v buňkách → view, který ho celý obsadí (contain-fit, může vzniknout okraj). */
export function viewForRect(rect:CameraRect,containerW:number,containerH:number,px:number):CameraView{
  const k=Math.min(containerW/(rect.w*px),containerH/(rect.h*px));
  return {x:containerW/2-rect.cx*px*k,y:containerH/2-rect.cy*px*k,k};
}
export type CameraFeed={current:()=>CameraView;subscribe:(listener:()=>void)=>()=>void};
export type RasterView={view:CameraView;columns:number;rows:number;px:number;width:number;height:number;dpr:number};
export const RasterViewport=createContext<RasterView | undefined>(undefined);
export const CameraContext=createContext<CameraFeed | undefined>(undefined);

export function useMapCamera(initial:CameraView,px:number){
  const [view,commit]=useState(initial),live=useRef(initial),painted=useRef(view),displayed=useRef(initial);
  const root=useRef<HTMLDivElement>(null),listeners=useRef(new Set<()=>void>()),frame=useRef(0),timer=useRef<ReturnType<typeof setTimeout>>();
  const pointers=useRef(new Set<number>());
  const settle=useCallback(()=>{clearTimeout(timer.current);if(!pointers.current.size)timer.current=setTimeout(()=>commit(live.current),200);},[]);
  const apply=useCallback(()=>{
    const v=live.current,node=root.current;if(!node)return;
    node.querySelectorAll<SVGGElement>("[data-camera-group]").forEach(g=>g.setAttribute("transform",`translate(${v.x},${v.y}) scale(${v.k})`));
    node.querySelectorAll<HTMLElement>(".map-scene-board").forEach(board=>{board.style.transform=`translate(${v.x}px,${v.y}px) scale(${v.k*px/24})`;});
    const tokens=node.querySelector<HTMLElement>('[data-tactical-surface="tokens"]');
    if(tokens){const p=painted.current,k=v.k/p.k;tokens.style.transformOrigin="0 0";tokens.style.transform=`translate(${v.x-p.x*k}px,${v.y-p.y*k}px) scale(${k})`;}
    const previous=displayed.current;displayed.current=v;
    if(previous.x!==v.x||previous.y!==v.y||previous.k!==v.k)listeners.current.forEach(listener=>listener());
  },[px]);
  const setView=useCallback((next:CameraView | ((previous:CameraView)=>CameraView))=>{
    const target=typeof next==="function"?next(live.current):next;
    if(![target.x,target.y,target.k].every(Number.isFinite)||target.k<=0)return;
    live.current=target;
    if(!frame.current)frame.current=requestAnimationFrame(()=>{frame.current=0;apply();});
    settle();
  },[apply,settle]);
  // painted se aktualizuje až po commitu — render, který React zahodí,
  // nesmí rozhodit korekci transformu žetonové vrstvy.
  useLayoutEffect(()=>{painted.current=view;apply();});
  useEffect(()=>{
    const node=root.current,target=node?.ownerDocument?.defaultView;if(!node||!target)return;
    const down=(event:PointerEvent)=>{pointers.current.add(event.pointerId);clearTimeout(timer.current);};
    const up=(event:PointerEvent)=>{if(pointers.current.delete(event.pointerId))settle();};
    node.addEventListener("pointerdown",down,true);target.addEventListener("pointerup",up,true);target.addEventListener("pointercancel",up,true);
    return()=>{node.removeEventListener("pointerdown",down,true);target.removeEventListener("pointerup",up,true);target.removeEventListener("pointercancel",up,true);};
  },[settle]);
  useEffect(()=>()=>{cancelAnimationFrame(frame.current);clearTimeout(timer.current);},[]);
  const [feed]=useState<CameraFeed>(()=>({current:()=>displayed.current,subscribe:listener=>{listeners.current.add(listener);return()=>{listeners.current.delete(listener);};}}));
  return {view,setView,live,root,feed};
}

export function RasterViewportProvider({view,columns,rows,px,children}:{view:CameraView;columns:number;rows:number;px:number;children:ReactNode}){
  const [dpr,setDpr]=useState(()=>typeof window==="undefined"?1:Math.min(2,window.devicePixelRatio || 1));
  const ref=useRef<SVGGElement>(null),[size,setSize]=useState({width:1600,height:1000});
  useEffect(()=>{
    const node=ref.current?.ownerSVGElement?.parentElement;if(!node)return;
    const resize=()=>{setDpr(Math.min(2,window.devicePixelRatio || 1));setSize({width:node.clientWidth || 1600,height:node.clientHeight || 1000});};
    resize();const observer=new ResizeObserver(resize);observer.observe(node);window.addEventListener("resize",resize);
    return()=>{observer.disconnect();window.removeEventListener("resize",resize);};
  },[]);
  const value=useMemo(()=>({view,columns,rows,px,...size,dpr}),[view,columns,rows,px,size,dpr]);
  return <RasterViewport.Provider value={value}><svg aria-hidden style={{position:"absolute",width:0,height:0,pointerEvents:"none"}}><g ref={ref}/></svg>{children}</RasterViewport.Provider>;
}
