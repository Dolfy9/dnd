import {afterEach,describe,expect,it,vi} from "vitest";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {AnimatedFxCanvas} from "../components/AnimatedFxCanvas";
import {CameraContext,type CameraFeed} from "../components/MapCamera";
import {fxCanvasSize,fxEnabled,fxPose,fxVisible,objectFx,staticFxObjects,type FxSprite} from "./animatedFx";
import type {MapV2} from "./mapV2";

const asset={id:"portal",nazev:"Portál",src:"portal.webp",anim:"portal" as const,srcVyp:"off.webp",blend:"screen" as const};
const object={id:"p",asset:"portal",x:4,y:4,w:2,h:2,rot:37,flip:true};
const map:MapV2={id:"m",nazev:"M",podklad:"krypta",mrizka:["........"],objekty:[object]};
const sprite:FxSprite=objectFx([object],{portal:asset})[0];
let tree:ReactTestRenderer|undefined;
afterEach(()=>{if(tree)act(()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();vi.restoreAllMocks();});

describe("canvas emitter preparation",()=>{
  it("precomputes deterministic phase, selected art and transforms, and keeps off sources for crossfades",()=>{
    const [f]=objectFx([object],{portal:asset});
    expect(f).toEqual(objectFx([object],{portal:asset})[0]);
    expect(f).toMatchObject({id:"p",src:"/repo/11_Mapy/portal.webp",x:96,y:96,w:48,h:48,flip:true,blend:"screen",on:true,replace:true});
    expect(f.rot).toBeCloseTo(37*Math.PI/180);
    expect(objectFx([{...object,zap:false}],{portal:asset})[0].on).toBe(false);
    expect(fxPose(f,0)).not.toEqual(fxPose(f,1));
    expect(fxPose({...f,kind:"ohen"},0)).toEqual(fxPose({...f,kind:"ohen"},1));
    expect(fxPose({...f,kind:"zare"},0)).toEqual(fxPose({...f,kind:"zare"},1));
    expect(fxPose({...f,kind:"water"},1)).toEqual({scale:1,rotation:0,opacity:1,dx:0});
  });
  it("handles empty, hidden, static, unknown and invalid objects without manufacturing artwork",()=>{
    expect(objectFx([],{})).toEqual([]);
    expect(objectFx([{...object,anim:false},{...object,dmOnly:true},{...object,w:NaN},{...object,w:0},{...object,asset:"missing"}],{portal:asset})).toEqual([]);
    expect(objectFx([{...object,dmOnly:true}],{portal:asset},true)[0].opacity).toBe(.55);
    expect(objectFx([{...object,asset:"img:custom.webp",anim:"ohen"}],{})[0].src).toBe("/repo/11_Mapy/bojove/custom.webp");
  });
  it("bakes non-animated source bases without mutating map state",()=>{
    const original=JSON.stringify(map),bases=staticFxObjects(map,{portal:asset});
    expect(bases[0]).toMatchObject({id:"p",anim:false,zap:false});
    expect(JSON.stringify(map)).toBe(original);
    expect(staticFxObjects({...map,objekty:undefined},{})).toEqual([]);
  });
  it("culls in live camera coordinates, includes rotated/glowing edges and caps DPR",()=>{
    expect(fxVisible(sprite,{x:0,y:0,k:1},24,400,300)).toBe(true);
    expect(fxVisible(sprite,{x:-1000,y:0,k:1},24,400,300)).toBe(false);
    expect(fxVisible({...sprite,x:-20},{x:0,y:0,k:1},24,400,300)).toBe(true);
    expect(fxCanvasSize(401,300,3)).toEqual({width:802,height:600,density:2});
    expect(fxCanvasSize(0,0,NaN)).toEqual({width:1,height:1,density:1});
    expect(fxEnabled(false,false,true)).toBe(true);
    for(const args of [[true,false,true],[false,true,true],[false,false,false]])expect(fxEnabled(...args as [boolean,boolean,boolean])).toBe(false);
  });
});

function harness(effects:FxSprite[]=[sprite],fail=false){
  let now=0,id=0,on=true,view={x:0,y:0,k:1};const callbacks=new Map<number,FrameRequestCallback>(),listeners=new Set<()=>void>();
  const c={setTransform:vi.fn(),clearRect:vi.fn(),save:vi.fn(),restore:vi.fn(),translate:vi.fn(),rotate:vi.fn(),scale:vi.fn(),drawImage:vi.fn<CanvasRenderingContext2D["drawImage"]>(),fillRect:vi.fn(),stroke:vi.fn(),ellipse:vi.fn(),beginPath:vi.fn(),lineTo:vi.fn(),moveTo:vi.fn(),closePath:vi.fn(),clip:vi.fn(),createPattern:()=>({}),createRadialGradient:()=>({addColorStop:vi.fn()})};
  const node={width:0,height:0,dataset:{} as Record<string,string>,parentElement:{clientWidth:400,clientHeight:300},getContext:()=>c};
  const doc=Object.assign(new EventTarget(),{hidden:false,createElement:()=>({getContext:()=>c})}),motion=Object.assign(new EventTarget(),{matches:false}),win=new EventTarget();
  vi.stubGlobal("document",doc);vi.stubGlobal("window",win);vi.stubGlobal("devicePixelRatio",3);vi.stubGlobal("matchMedia",()=>motion);vi.stubGlobal("localStorage",{getItem:()=>on?"on":"off"});
  vi.stubGlobal("ResizeObserver",class {observe(){}disconnect(){}});
  vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>{callbacks.set(++id,fn);return id;});vi.stubGlobal("cancelAnimationFrame",(id:number)=>callbacks.delete(id));
  vi.spyOn(performance,"now").mockImplementation(()=>now);
  vi.stubGlobal("Image",class {onload=()=>{};onerror=()=>{};set src(_:string){queueMicrotask(()=>fail?this.onerror():this.onload());}});
  const feed:CameraFeed={current:()=>view,subscribe:listener=>{listeners.add(listener);return()=>{listeners.delete(listener);};}};
  const element=(fx=effects)=><CameraContext.Provider value={feed}><AnimatedFxCanvas effects={fx} view={{x:0,y:0,k:1}}/></CameraContext.Provider>;
  act(()=>{tree=create(element(),{createNodeMock:()=>node});});
  return {node,c,doc,motion,win,callbacks,element,listeners,setOn:(value:boolean)=>{on=value;win.dispatchEvent(new Event("map-animations"));},camera:(x:number)=>{view={...view,x};listeners.forEach(fn=>fn());},frame:async(time:number)=>{now=time;const current=[...callbacks.values()];callbacks.clear();await act(async()=>{current.forEach(fn=>fn(time));});}};
}

describe("single canvas lifecycle",()=>{
  it("uses a single 30fps loop, draws sprites/glows, and follows the ref camera without restarting",async()=>{
    const h=harness();expect(h.node).toMatchObject({width:800,height:600});expect(h.callbacks.size).toBe(1);
    await h.frame(0);await h.frame(34);expect(h.c.drawImage).toHaveBeenCalled();const draws=h.node.dataset.fxDraws;
    await h.frame(40);expect(h.node.dataset.fxDraws).toBe(draws);
    const pose=h.c.scale.mock.calls[h.c.scale.mock.calls.length-1];h.camera(25);
    expect(h.node.dataset.fxDraws).not.toBe(draws);expect(h.c.scale.mock.calls[h.c.scale.mock.calls.length-1]).toEqual(pose);
    h.camera(-1000);
    const reprojected=h.node.dataset.fxDraws;await h.frame(50);expect(h.node.dataset.fxDraws).toBe(reprojected);
    await h.frame(68);expect(h.node.dataset.fxVisible).toBe("0");
    expect(h.callbacks.size).toBe(1);expect(h.c.setTransform).toHaveBeenLastCalledWith(2,0,0,2,-2000,0);
  });
  it("pauses for hidden tabs, reduced motion and the animation toggle, resuming with one loop",async()=>{
    const h=harness();await h.frame(0);await h.frame(34);
    for(const reason of ["hidden","reduced","off"]){
      if(reason==="hidden"){h.doc.hidden=true;h.doc.dispatchEvent(new Event("visibilitychange"));}
      if(reason==="reduced"){h.motion.matches=true;h.motion.dispatchEvent(new Event("change"));}
      if(reason==="off")h.setOn(false);
      expect(h.callbacks.size).toBe(0);expect(h.node.dataset.fxRunning).toBe("false");
      h.doc.hidden=false;h.motion.matches=false;h.setOn(true);expect(h.callbacks.size).toBe(1);
    }
    act(()=>tree!.unmount());tree=undefined;expect(h.callbacks.size).toBe(0);expect(h.listeners.size).toBe(0);
    h.win.dispatchEvent(new Event("map-animations"));expect(h.callbacks.size).toBe(0);
  });
  it("crossfades source on/off without CSS nodes and keeps a static on frame when motion is disabled",async()=>{
    const h=harness();await h.frame(0);await h.frame(34);h.c.drawImage.mockClear();
    act(()=>tree!.update(h.element([{...sprite,on:false}])));await h.frame(500);expect(h.c.drawImage).not.toHaveBeenCalled();
    act(()=>tree!.update(h.element([sprite])));await h.frame(1000);expect(h.c.drawImage).toHaveBeenCalled();
    h.c.drawImage.mockClear();h.setOn(false);expect(h.c.drawImage).toHaveBeenCalled();expect(h.callbacks.size).toBe(0);
  });
  it("handles empty scenes and failed sprites without crashing or keeping orphaned loops",async()=>{
    const empty=harness([]);await empty.frame(0);expect(empty.c.drawImage).not.toHaveBeenCalled();
    act(()=>tree!.unmount());tree=undefined;
    const missing=harness([{...sprite,id:"broken",src:"broken.webp",color:undefined}],true);await missing.frame(0);await missing.frame(34);
    expect(missing.c.drawImage).not.toHaveBeenCalled();expect(missing.callbacks.size).toBe(1);
  });
  it("prepares masked water frames once and animates their frame offset on the shared canvas",async()=>{
    const h=harness([{...sprite,id:"water",kind:"water",mask:"mask.svg",src:"waves.webp",w:96,h:96,color:undefined}]);
    await h.frame(0);h.c.drawImage.mockClear();await h.frame(150);const first=h.c.drawImage.mock.calls[h.c.drawImage.mock.calls.length-1]?.[0];
    await h.frame(300);expect(h.c.drawImage.mock.calls[h.c.drawImage.mock.calls.length-1]?.[0]).not.toBe(first);expect(h.callbacks.size).toBe(1);
  });
  it("bakes moving emitter streaks into cached water frames, not new per-frame layers",async()=>{
    const h=harness([{...sprite,id:"reflection",kind:"water",mask:"reflect-mask.svg",src:"reflect-waves.webp",w:96,h:96,color:undefined,reflections:[{x:96,y:96,radius:96,color:"#ffcc88",opacity:1,clip:[[0,0],[10,0],[10,10]]}]}]);
    await h.frame(0);const strokes=h.c.stroke.mock.calls.length;expect(strokes).toBeGreaterThan(0);expect(h.c.clip).toHaveBeenCalled();
    expect(h.c.ellipse).toHaveBeenCalledTimes(24);expect(new Set(h.c.ellipse.mock.calls.map(args=>args[2])).size).toBeGreaterThan(3);
    await h.frame(150);await h.frame(300);expect(h.c.stroke.mock.calls).toHaveLength(strokes);expect(h.callbacks.size).toBe(1);
  });
  it("reprojects paused artwork on the applied camera without starting an animation loop",async()=>{
    const h=harness();await h.frame(0);h.setOn(false);h.camera(25);
    expect(h.c.setTransform).toHaveBeenLastCalledWith(2,0,0,2,50,0);
    expect(h.callbacks.size).toBe(0);expect(h.node.dataset.fxRunning).toBe("false");
  });
});
