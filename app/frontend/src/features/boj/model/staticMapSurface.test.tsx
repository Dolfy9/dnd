import { afterEach, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import { StaticMapSurface, StaticRasterReady } from "../components/StaticMapSurface";
import { rasterizeAtmosphere } from "./atmosphereRaster";

vi.mock("./atmosphereRaster", () => ({ rasterizeAtmosphere: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.mocked(rasterizeAtmosphere).mockReset(); });

it("defers background surface raster work until the atmosphere bake finishes",async()=>{
  const bake=vi.mocked(rasterizeAtmosphere).mockResolvedValue("blob:ready");
  vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  const surface=<StaticMapSurface revision="gate" width={2} height={2} name="grid"><rect/></StaticMapSurface>;
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(<StaticRasterReady.Provider value={false}>{surface}</StaticRasterReady.Provider>);});
  expect(bake).not.toHaveBeenCalled();
  await act(async()=>tree!.update(<StaticRasterReady.Provider value>{surface}</StaticRasterReady.Provider>));
  expect(bake).toHaveBeenCalledTimes(1);act(()=>tree!.unmount());
});

it("reuses a static surface across hover/camera renders and replaces it only for a new revision", async () => {
  const bake=vi.mocked(rasterizeAtmosphere).mockResolvedValue("blob:first");
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  let tree: ReturnType<typeof create>;
  await act(async()=>{tree=create(<StaticMapSurface revision="a" width={100} height={80} name="grid"><rect width={100}/></StaticMapSurface>);});
  expect(tree!.root.findByType("image").props.href).toBe("blob:first");
  await act(async()=>tree!.update(<StaticMapSurface revision="a" width={100} height={80} name="grid"><rect width={100}/></StaticMapSurface>));
  expect(bake).toHaveBeenCalledTimes(1);
  bake.mockResolvedValue("blob:next");
  await act(async()=>tree!.update(<StaticMapSurface revision="b" width={100} height={80} name="grid"><rect width={20}/></StaticMapSurface>));
  expect(bake).toHaveBeenCalledTimes(2);expect(revoke).toHaveBeenCalledWith("blob:first");
  expect(tree!.root.findByType("image").props.href).toBe("blob:next");
  act(()=>tree!.unmount());expect(revoke).toHaveBeenCalledWith("blob:next");
});

it("keeps current vectors on failure, including an empty surface", async()=>{
  vi.mocked(rasterizeAtmosphere).mockRejectedValue(new Error("canvas"));
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(<StaticMapSurface revision="empty" width={1} height={1} name="empty">{null}</StaticMapSurface>);});
  expect(tree!.root.findAllByType("image")).toHaveLength(0);
  await act(async()=>tree!.update(<StaticMapSurface revision="fog-change" width={1} height={1} name="fog"><rect fill="black"/></StaticMapSurface>));
  expect(tree!.root.findByType("rect").props.fill).toBe("black");act(()=>tree!.unmount());
});

it("never displays a stale fog bitmap and releases a late completion after unmount",async()=>{
  let finish!:(url:string)=>void;
  vi.mocked(rasterizeAtmosphere).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(<StaticMapSurface revision="fog" width={20} height={20} name="fog"><rect fill="black"/></StaticMapSurface>);});
  expect(tree!.root.findAllByType("image")).toHaveLength(0);act(()=>tree!.unmount());
  await act(async()=>finish("blob:late"));expect(revoke).toHaveBeenCalledWith("blob:late");
});
