import {afterEach,expect,it,vi} from "vitest";
import {act,create} from "react-test-renderer";
import {rasterTiles,tileSvg} from "./rasterTiles";
import {CameraContext,RasterViewport,useMapCamera,type CameraView,type RasterView} from "../components/MapCamera";
import {PlayerFogCanvas} from "../components/PlayerFogCanvas";
import {StaticMapSurface} from "../components/StaticMapSurface";
import {rasterizeAtmosphere} from "./atmosphereRaster";

vi.mock("./atmosphereRaster",()=>({rasterizeAtmosphere:vi.fn()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();vi.mocked(rasterizeAtmosphere).mockReset();});
const view:RasterView={columns:80,rows:60,px:48,view:{x:-100,y:-100,k:2},width:1600,height:1000,dpr:2};

it("udrží dlaždice do 4096 px, hustotu zoom × DPR a pouze okolí viewportu",()=>{
  const tiles=rasterTiles(1920,1440,view);
  expect(tiles.length).toBeGreaterThan(0);
  for(const t of tiles){expect(t.density).toBe(8);expect(t.width*t.density).toBeLessThanOrEqual(4096);expect(t.height*t.density).toBeLessThanOrEqual(4096);}
  expect(tiles.reduce((sum,t)=>sum+t.width*t.height,0)).toBeLessThan(1920*1440/4);
  expect(rasterTiles(1920,1440,view,.5)[0].density).toBe(4);
  expect(rasterTiles(0,0,view)).toEqual([]);
  expect(rasterTiles(1920,1440,{...view,view:{x:100000,y:100000,k:1}})).toEqual([]);
  expect(tileSvg('<svg width="10" height="20" viewBox="0 0 10 20"><rect/></svg>',{x:1,y:2,width:3,height:4,density:2})).toContain('viewBox="1 2 3 4"');
});

it("ponechá starou dlaždici při změně rozlišení i při chybě a uvolní URL",async()=>{
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  vi.mocked(rasterizeAtmosphere).mockResolvedValue("blob:first");
  let tree:ReturnType<typeof create>;
  const surface=(v:RasterView)=><RasterViewport.Provider value={v}><StaticMapSurface name="terrain" width={1920} height={1440} revision="same"><rect/></StaticMapSurface></RasterViewport.Provider>;
  await act(async()=>{tree=create(surface(view));});
  expect(tree!.root.findAllByType("image").some(i=>i.props.href==="blob:first")).toBe(true);
  let resolve!:(value:string)=>void;const pending=new Promise<string>(r=>{resolve=r;});vi.mocked(rasterizeAtmosphere).mockReturnValue(pending);
  const next={...view,view:{...view.view,k:1}};
  await act(async()=>tree!.update(surface(next)));
  expect(tree!.root.findAllByType("image").some(i=>i.props.href==="blob:first")).toBe(true);
  await act(async()=>resolve("blob:next"));expect(revoke).toHaveBeenCalledWith("blob:first");
  vi.mocked(rasterizeAtmosphere).mockRejectedValue(new Error("canvas"));
  await act(async()=>tree!.update(surface({...next,view:{...next.view,k:1.5}})));
  expect(tree!.root.findAllByType("image").some(i=>i.props.href==="blob:next")).toBe(true);
  act(()=>tree!.unmount());expect(revoke).toHaveBeenCalledWith("blob:next");
});

it("kamera mění DOM v rAF bez React renderu a rozlišení potvrdí až po 200 ms",()=>{
  vi.useFakeTimers();vi.stubGlobal("requestAnimationFrame",(cb:()=>void)=>setTimeout(cb,16));vi.stubGlobal("cancelAnimationFrame",clearTimeout);
  const group={setAttribute:vi.fn()},board={style:{}},tokens={style:{}};
  const handlers:Record<string,(e:{pointerId:number})=>void>={},events={addEventListener:(type:string,cb:(e:{pointerId:number})=>void)=>{handlers[type]=cb;},removeEventListener:vi.fn()};
  const node={...events,ownerDocument:{defaultView:events},querySelectorAll:(selector:string)=>selector==="[data-camera-group]"?[group]:[board],querySelector:()=>tokens};
  let renders=0,camera!:ReturnType<typeof useMapCamera>;
  function Harness(){renders++;camera=useMapCamera({x:0,y:0,k:1},48);return <div ref={camera.root}/>;}
  let tree:ReturnType<typeof create>;act(()=>{tree=create(<Harness/>,{createNodeMock:()=>node});});
  const observed:CameraView[]=[];camera.feed.subscribe(()=>observed.push(camera.feed.current()));
  const baseline=renders;act(()=>{
    camera.setView({x:20,y:30,k:2});
    expect(camera.live.current).toEqual({x:20,y:30,k:2});expect(camera.feed.current()).toEqual({x:0,y:0,k:1});
    vi.advanceTimersByTime(16);
  });
  expect(camera.feed.current()).toEqual({x:20,y:30,k:2});expect(observed[observed.length-1]).toEqual({x:20,y:30,k:2});
  expect(renders).toBe(baseline);expect(group.setAttribute).toHaveBeenLastCalledWith("transform","translate(20,30) scale(2)");
  act(()=>{vi.advanceTimersByTime(184);});expect(renders).toBe(baseline+1);
  expect(observed).toHaveLength(1);
  act(()=>{camera.setView({x:NaN,y:0,k:0});vi.advanceTimersByTime(250);});expect(renders).toBe(baseline+1);
  act(()=>{handlers.pointerdown({pointerId:1});camera.setView({x:40,y:0,k:2});vi.advanceTimersByTime(600);});expect(renders).toBe(baseline+1);
  act(()=>{handlers.pointerup({pointerId:1});vi.advanceTimersByTime(200);});expect(renders).toBe(baseline+2);
  act(()=>tree!.unmount());
});
it("při posunu používá stálou mřížku a znovu použije hotové dlaždice, nikoli artwork",async()=>{
  vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  vi.mocked(rasterizeAtmosphere).mockImplementation(async()=>`blob:${vi.mocked(rasterizeAtmosphere).mock.calls.length}`);
  const v={...view,px:24,dpr:1,width:400,height:300,view:{x:0,y:0,k:1}};
  const surface=(x:number,revision="red")=><RasterViewport.Provider value={{...v,view:{...v.view,x}}}><StaticMapSurface name="scene" revision={revision} width={1920} height={1440}><rect fill={revision}/></StaticMapSurface></RasterViewport.Provider>;
  let tree:ReturnType<typeof create>;await act(async()=>{tree=create(surface(0));});
  const count=vi.mocked(rasterizeAtmosphere).mock.calls.length;
  await act(async()=>tree!.update(surface(-100)));expect(rasterizeAtmosphere).toHaveBeenCalledTimes(count);
  await act(async()=>tree!.update(surface(-1000)));expect(rasterizeAtmosphere).toHaveBeenCalledTimes(count+1);
  await act(async()=>tree!.update(surface(0)));expect(rasterizeAtmosphere).toHaveBeenCalledTimes(count+1);
  await act(async()=>tree!.update(surface(0,"blue")));expect(vi.mocked(rasterizeAtmosphere).mock.calls.length).toBeGreaterThan(count+1);
  act(()=>tree!.unmount());
});
it("ponechá i celomapový náhled do připravené náhrady a URL uvolní až po změně DOM",async()=>{
  let tree:ReturnType<typeof create>|undefined,mounted=true;
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(url=>{
    if(mounted&&tree)expect(tree.root.findAllByType("image").some(i=>i.props.href===url)).toBe(false);
  });
  vi.mocked(rasterizeAtmosphere).mockResolvedValue("blob:old-preview");
  const surface=(revision:string)=><StaticMapSurface name="preview" width={24} height={24} revision={revision}><rect fill={revision}/></StaticMapSurface>;
  await act(async()=>{tree=create(surface("red"));});
  let resolve!:(url:string)=>void;vi.mocked(rasterizeAtmosphere).mockImplementation(()=>new Promise(r=>{resolve=r;}));
  await act(async()=>tree!.update(surface("blue")));
  expect(tree!.root.findByType("image").props.href).toBe("blob:old-preview");expect(revoke).not.toHaveBeenCalled();
  await act(async()=>resolve("blob:new-preview"));expect(revoke).toHaveBeenCalledWith("blob:old-preview");
  vi.mocked(rasterizeAtmosphere).mockRejectedValue(new Error("decode"));await act(async()=>tree!.update(surface("green")));
  expect(tree!.root.findByType("image").props.href).toBe("blob:new-preview");
  mounted=false;act(()=>tree!.unmount());expect(revoke).toHaveBeenCalledWith("blob:new-preview");
});
it("při přepnutí zdroje nebo dveří ponechá starou scénu do dokončení bake a krátkého crossfade",async()=>{
  vi.useFakeTimers();const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  vi.mocked(rasterizeAtmosphere).mockImplementation(async(source,_w,_h,density)=>source.includes('fill="red"')?density>1?"blob:tile-red":"blob:legacy-red":"blob:blue");
  const v={...view,columns:1,rows:1,width:24,height:24,view:{x:0,y:0,k:1},dpr:1};
  const surface=(color:string)=><RasterViewport.Provider value={v}><StaticMapSurface crossfade name="scene" width={24} height={24} revision={color}><rect fill={color}/></StaticMapSurface></RasterViewport.Provider>;
  let tree:ReturnType<typeof create>;await act(async()=>{tree=create(surface("red"));});
  let resolve!:(url:string)=>void;const pending=new Promise<string>(r=>{resolve=r;});vi.mocked(rasterizeAtmosphere).mockReturnValue(pending);
  await act(async()=>tree!.update(surface("blue")));
  expect(tree!.root.findAllByType("image").some(i=>i.props.href==="blob:tile-red")).toBe(true);
  await act(async()=>resolve("blob:blue"));expect(tree!.root.findAllByProps({"data-scene-crossfade":true})).toHaveLength(1);
  expect(revoke).not.toHaveBeenCalledWith("blob:tile-red");
  act(()=>{vi.advanceTimersByTime(450);});expect(tree!.root.findAllByProps({"data-scene-crossfade":true})).toHaveLength(0);
  expect(revoke).toHaveBeenCalledWith("blob:tile-red");act(()=>tree!.unmount());expect(revoke).toHaveBeenCalledWith("blob:blue");
});

it("vykreslí fog masku ve viewport DPR, při chybě artworku zůstane neznámá oblast neprůhledná",async()=>{
  vi.useFakeTimers();vi.stubGlobal("requestAnimationFrame",(cb:()=>void)=>setTimeout(cb,16));vi.stubGlobal("cancelAnimationFrame",clearTimeout);
  vi.stubGlobal("window",{devicePixelRatio:3});vi.stubGlobal("ResizeObserver",class{observe(){}disconnect(){}});
  vi.mocked(rasterizeAtmosphere).mockRejectedValue(new Error("artwork"));
  const ctx={scale:vi.fn(),fillRect:vi.fn(),drawImage:vi.fn(),globalCompositeOperation:"source-over",fillStyle:"",imageSmoothingEnabled:false};
  const node={clientWidth:200,clientHeight:100,width:0,height:0,style:{},getContext:()=>ctx};
  let current:CameraView={x:0,y:0,k:1},notify=()=>{};
  const feed={current:()=>current,subscribe:(listener:()=>void)=>{notify=listener;return()=>{};}};
  const props={map:{id:"m",nazev:"M",podklad:"krypta",mrizka:[".."]},S:{},base:"#11151d",view:current,px:48};
  const surface=(visible:boolean)=><CameraContext.Provider value={feed}><RasterViewport.Provider value={{...view,columns:2,rows:1}}><PlayerFogCanvas {...props} fog={{on:true,revealed:{},visible:visible?{"0,0":1}:{}}}/></RasterViewport.Provider></CameraContext.Provider>;
  let tree:ReturnType<typeof create>;await act(async()=>{tree=create(surface(false),{createNodeMock:()=>node});});
  expect(node.width).toBe(400);expect(node.height).toBe(200);expect(ctx.fillRect).toHaveBeenLastCalledWith(0,0,200,100);expect(ctx.drawImage).not.toHaveBeenCalled();
  await act(async()=>tree!.update(surface(true)));expect(ctx.fillRect).toHaveBeenLastCalledWith(0,0,48,48);expect(ctx.imageSmoothingEnabled).toBe(true);
  act(()=>{current={x:20,y:0,k:1};notify();vi.advanceTimersByTime(16);});expect(ctx.fillRect).toHaveBeenLastCalledWith(20,0,48,48);
  act(()=>tree!.unmount());
});
