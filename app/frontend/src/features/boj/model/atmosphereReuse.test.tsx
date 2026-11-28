import { expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import { MapAtmosphereLayer } from "../components/MapAtmoLayers";
import { bakeAtmosphere } from "./atmosphereRaster";
import type { MapV2 } from "./mapV2";

vi.mock("./atmosphereRaster",()=>({bakeAtmosphere:vi.fn(async()=>({dark:"blob:dark",glow:"blob:glow"}))}));
it("does not bake identical static artwork again when animations are paused",async()=>{
  vi.useFakeTimers();vi.stubGlobal("window",{devicePixelRatio:1,addEventListener:vi.fn(),removeEventListener:vi.fn()});
  vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  const map:MapV2={id:"reuse",nazev:"Krypta",podklad:"krypta",mrizka:[".."],atmosfera:{amb:.3,barva:"#101522"}};
  let tree:ReturnType<typeof create>;
  try{
    await act(async()=>{tree=create(<MapAtmosphereLayer map={map} animated/>);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(200);});expect(bakeAtmosphere).toHaveBeenCalledTimes(1);
    await act(async()=>tree!.update(<MapAtmosphereLayer map={map} animated={false}/>));
    await act(async()=>{await vi.advanceTimersByTimeAsync(200);});expect(bakeAtmosphere).toHaveBeenCalledTimes(1);
    act(()=>tree!.unmount());
  }finally{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();}
});
