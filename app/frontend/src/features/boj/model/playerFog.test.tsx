import { afterEach, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import { fogMemoryBitmap, paintPlayerFog } from "./playerFog";
import { PlayerFogCanvas } from "../components/PlayerFogCanvas";
import { rasterizeAtmosphere } from "./atmosphereRaster";

vi.mock("./atmosphereRaster",()=>({rasterizeAtmosphere:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.mocked(rasterizeAtmosphere).mockReset();});
const context = () => ({fillRect:vi.fn(),drawImage:vi.fn(),scale:vi.fn(),globalCompositeOperation:"source-over",filter:"none"}) as unknown as CanvasRenderingContext2D;

it("paints opaque unknown cells, remembered artwork, then punches live holes in map-aligned coordinates",()=>{
  const ctx=context(),live={} as HTMLImageElement,memory={} as HTMLCanvasElement;
  const operations:string[]=[];
  vi.mocked(ctx.drawImage).mockImplementation(()=>{operations.push(ctx.globalCompositeOperation);});
  paintPlayerFog(ctx,800,600,{x:-230,y:80,k:.9},3840,2880,live,memory);
  expect(ctx.fillRect).toHaveBeenCalledWith(0,0,800,600);
  expect(ctx.drawImage).toHaveBeenNthCalledWith(1,memory,-230,80,3456,2592);
  expect(ctx.drawImage).toHaveBeenNthCalledWith(2,live,-230,80,3456,2592);
  expect(operations).toEqual(["source-over","destination-out"]);
  expect(ctx.globalCompositeOperation).toBe("source-over");
  vi.mocked(ctx.drawImage).mockClear();
  paintPlayerFog(ctx,1,1,{x:0,y:0,k:1},1,1,live);
  expect(ctx.drawImage).toHaveBeenCalledTimes(1);
});

it("masks and darkens memory once and rejects unavailable canvas contexts",()=>{
  const ctx=context(),canvas={width:0,height:0,getContext:()=>ctx};
  vi.stubGlobal("document",{createElement:()=>canvas});
  const art={naturalWidth:1024,naturalHeight:768} as HTMLImageElement,mask={} as HTMLImageElement;
  expect(fogMemoryBitmap(art,mask)).toBe(canvas);
  expect(ctx.drawImage).toHaveBeenLastCalledWith(mask,0,0,1024,768);
  expect(ctx.globalCompositeOperation).toBe("destination-in");
  vi.mocked(ctx.drawImage).mockClear();fogMemoryBitmap(art);expect(ctx.drawImage).toHaveBeenCalledOnce();expect(ctx.imageSmoothingEnabled).toBe(true);
  canvas.getContext=()=>null!;
  expect(()=>fogMemoryBitmap(art,mask)).toThrow("Fog canvas unavailable");
});

it("fails closed for missing or failed masks and repaints only on visibility/camera changes",async()=>{
  const ctx=context(),node={clientWidth:200,clientHeight:100,getContext:()=>ctx};
  vi.stubGlobal("window",{devicePixelRatio:2});
  vi.stubGlobal("ResizeObserver",class {constructor(private callback:()=>void){} observe(){this.callback();} disconnect(){}});
  vi.stubGlobal("Image",class {onload=()=>{};onerror=()=>{};set src(src:string){queueMicrotask(()=>src==="bad"?this.onerror():this.onload());}});
  vi.mocked(rasterizeAtmosphere).mockRejectedValue(new Error("bitmap"));
  const props={map:{id:"m",nazev:"M",podklad:"krypta",mrizka:[".."]},S:{},base:"#11151d",view:{x:0,y:0,k:1},px:48};
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(<PlayerFogCanvas {...props}/>,{createNodeMock:()=>node});});
  expect(tree!.root.findAllByProps({"data-fog-fallback":true})).toHaveLength(1);
  await act(async()=>tree!.update(<PlayerFogCanvas {...props} visible="live" memory="memory"/>));
  expect(tree!.root.findAllByProps({"data-fog-fallback":true})).toHaveLength(0);
  const calls=vi.mocked(ctx.fillRect).mock.calls.length;
  await act(async()=>tree!.update(<PlayerFogCanvas {...props} visible="live" memory="memory"/>));
  expect(ctx.fillRect).toHaveBeenCalledTimes(calls);
  await act(async()=>tree!.update(<PlayerFogCanvas {...props} visible="bad" memory="memory"/>));
  expect(tree!.root.findAllByProps({"data-fog-fallback":true})).toHaveLength(1);
  act(()=>tree!.unmount());
});
