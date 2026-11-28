import {afterEach,expect,it,vi} from "vitest";
import {fetchAssetManifest,fetchTextureManifest} from "./manifest";

afterEach(()=>vi.unstubAllGlobals());
it.each([{}, {assety:[],textury:[]}, null])("retains authored artwork when the served catalog is empty or unavailable: %s",async body=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify(body),{status:body===null?500:200})));
  expect((await fetchAssetManifest())["kat-ossuary-wall"].src).toContain("Katakomby/");
  expect((await fetchTextureManifest())["kat-ossuary-floor"].src).toContain("kat-ossuary-floor");
});
it("keeps server overrides and custom uploads alongside bundled artwork",async()=>{
  const override={id:"kat-ossuary-wall",src:"custom/wall.webp"},upload={id:"upload",src:"custom/upload.webp"};
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({assety:[override,upload]}))));
  const assets=await fetchAssetManifest();
  expect(assets[override.id]).toEqual(override);expect(assets.upload).toEqual(upload);
  expect(assets["kat-necro-altar"]).toBeDefined();
});
