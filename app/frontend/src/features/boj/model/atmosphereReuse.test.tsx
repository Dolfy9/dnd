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
it.each(["normal", "empty", "failure"])("releases dependent surfaces after %s atmosphere", async kind => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {devicePixelRatio:1,addEventListener:vi.fn(),removeEventListener:vi.fn()});
  vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  vi.mocked(bakeAtmosphere).mockClear();
  if (kind === "failure") vi.mocked(bakeAtmosphere).mockRejectedValueOnce(new Error("Raster unavailable"));
  const onBaked = vi.fn();
  const map:MapV2 = {id:"ready",nazev:"Krypta",podklad:"krypta",mrizka:[".."],atmosfera:{amb:kind === "empty" ? 1 : .3,barva:"#101522"}};
  let tree:ReturnType<typeof create>;
  try {
    await act(async()=>{tree=create(<MapAtmosphereLayer map={map} onBaked={onBaked}/>);});
    if (kind !== "empty") expect(onBaked).toHaveBeenLastCalledWith(false);
    await act(async()=>{await vi.advanceTimersByTimeAsync(200);});
    expect(onBaked).toHaveBeenLastCalledWith(true);
    expect(bakeAtmosphere).toHaveBeenCalledTimes(kind === "empty" ? 0 : 1);
    act(()=>tree!.unmount());
  } finally {vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();}
});
