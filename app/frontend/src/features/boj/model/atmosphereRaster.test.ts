import { afterEach, describe, expect, it, vi } from "vitest";
import { atmosphereBitmapSize, bakeAtmosphere, embedSvgImages, rasterizeAtmosphere } from "./atmosphereRaster";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("atmosphere bitmap baking", () => {
  it("embeds repeated sized artwork once while preserving instance geometry and aspect ratios",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,blob:async()=>new Blob(["deduplicated"])})));
    vi.stubGlobal("FileReader",class {result="data:image/webp;base64,once";onload=()=>{};readAsDataURL(){queueMicrotask(()=>this.onload());}});
    vi.stubGlobal("Image",class {naturalWidth=200;naturalHeight=100;onload=()=>{};set src(_:string){queueMicrotask(()=>this.onload());}});
    const source='<svg><image href="/repo/repeated.webp" x="-10" width="20" height="30" transform="rotate(20)"></image><image href="/repo/repeated.webp" width="80" height="50"/></svg>';
    const result=await embedSvgImages(source);
    expect(result.match(/data:image\/webp;base64,once/g)).toHaveLength(1);
    expect(result).toContain('viewBox="0 0 200 100" preserveAspectRatio="xMidYMid meet"');
    expect(result).toContain('<use href="#embedded-artwork-0" x="-10" width="20" height="30" transform="rotate(20)"></use>');
    expect(result).toContain('<use href="#embedded-artwork-0" width="80" height="50"/>');
    expect(await embedSvgImages('<svg/>')).toBe('<svg/>');
    vi.stubGlobal("Image",class {onerror=()=>{};set src(_:string){queueMicrotask(()=>this.onerror());}});
    await expect(embedSvgImages(source)).rejects.toThrow("Artwork image unavailable");
  });
  it("embeds overlapping image URLs independently without rewriting unrelated SVG text",async()=>{
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>({ok:true,blob:async()=>new Blob([url])})));
    vi.stubGlobal("FileReader",class {result="";onload=()=>{};readAsDataURL(blob:Blob){blob.text().then(t=>{this.result="data:"+t;this.onload();});}});
    const svg='<svg data-source="/repo/prefix.webp"><image href="/repo/prefix.webp"/><image href="/repo/prefix.webp?v=2"/><image href="/repo/prefix.webp"/></svg>';
    expect(await embedSvgImages(svg)).toBe('<svg data-source="/repo/prefix.webp"><image href="data:/repo/prefix.webp"/><image href="data:/repo/prefix.webp?v=2"/><image href="data:/repo/prefix.webp"/></svg>');
  });
  it("uses device pixels, caps the long side and tolerates empty/non-finite dimensions", () => {
    expect(atmosphereBitmapSize(100, 200, 2, 4096)).toEqual({width:200,height:400});
    expect(atmosphereBitmapSize(8000, 4000, 2, 4096)).toEqual({width:4096,height:2048});
    expect(atmosphereBitmapSize(4000, 8000, 2, 2048)).toEqual({width:1024,height:2048});
    expect(atmosphereBitmapSize(0, NaN, Infinity, -1)).toEqual({width:1,height:1});
  });

  function setup() {
    let number = 0;
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:test-" + ++number);
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let fail = false;
    vi.stubGlobal("Image", class {
      onload = () => {}; onerror = () => {};
      set src(_: string) { queueMicrotask(() => fail ? this.onerror() : this.onload()); }
    });
    const draw = vi.fn();
    const canvas = {width:0,height:0,getContext:() => ({drawImage:draw}),toBlob:(callback:(blob:Blob|null)=>void) => callback(new Blob(["png"]))};
    vi.stubGlobal("document", {createElement:() => canvas});
    return {create,revoke,draw,canvas,fail:() => { fail = true; }};
  }

  it("bakes two alpha PNGs at independently capped resolutions and releases SVG URLs", async () => {
    const {create,revoke,draw} = setup();
    const result = await bakeAtmosphere("<svg>dark</svg>", "<svg>glow</svg>", 8000, 4000, 2);
    expect(result).toEqual({dark:"blob:test-3",glow:"blob:test-4"});
    expect(create).toHaveBeenCalledTimes(4);
    expect(draw.mock.calls.map(call=>call.slice(1))).toEqual([[0,0,768,384],[0,0,512,256]]);
    expect(revoke.mock.calls.flat()).toEqual(["blob:test-1","blob:test-2"]);
  });

  it("releases SVG URLs on image and canvas errors", async () => {
    const {fail,revoke,canvas} = setup();
    canvas.getContext = () => null!;
    await expect(rasterizeAtmosphere("empty", 10, 10, 1, 100)).rejects.toThrow("canvas unavailable");
    fail();
    await expect(rasterizeAtmosphere("bad", 10, 10, 1, 100)).rejects.toThrow("image unavailable");
    expect(revoke.mock.calls.flat()).toEqual(["blob:test-1","blob:test-2"]);
  });

  it("použije asynchronní kódování OffscreenCanvas a při chybě přejde na canvas",async()=>{
    const {revoke,draw}=setup(),encode=vi.fn().mockResolvedValueOnce(new Blob(["png"])).mockRejectedValueOnce(new Error("encode"));
    vi.stubGlobal("OffscreenCanvas",class {getContext(){return {drawImage:vi.fn()};}convertToBlob=encode;});
    await rasterizeAtmosphere("<svg/>",20,10,2,4096);
    expect(encode).toHaveBeenCalledWith({type:"image/png"});expect(draw).not.toHaveBeenCalled();
    await rasterizeAtmosphere("<svg/>",20,10,2,4096);
    expect(draw).toHaveBeenCalledWith(expect.anything(),0,0,40,20);expect(revoke).toHaveBeenCalledTimes(2);
  });

  it("releases SVGs without allocating output URLs when either bitmap fails", async () => {
    const {revoke,canvas} = setup();
    let count=0;
    canvas.toBlob = callback => callback(++count === 1 ? new Blob(["png"]) : null);
    await expect(bakeAtmosphere("dark", "glow", 10, 10, 1)).rejects.toThrow("bake failed");
    expect(revoke.mock.calls.flat()).toEqual(["blob:test-1","blob:test-2"]);
  });

  it("sizes the SVG raster itself while preserving its map-space viewBox",async()=>{
    const {create}=setup();
    await rasterizeAtmosphere('<svg width="8000" height="4000" viewBox="0 0 8000 4000"><rect width="8000" height="4000"/></svg>',8000,4000,2,1024);
    const source=await (create.mock.calls[0][0] as Blob).text();
    expect(source).toContain('viewBox="0 0 8000 4000" width="1024" height="512"');
    expect(source).toContain('<rect width="8000" height="4000"/>');
  });

  it("publikuje PNG až po dekódování a při chybě dekódování uvolní jeho URL",async()=>{
    const {revoke}=setup();let resolve!:()=>void;
    const decoded=new Promise<void>(r=>{resolve=r;}),decode=vi.fn(()=>decoded);
    vi.stubGlobal("Image",class {
      onload=()=>{};decode=decode;
      set src(_:string){queueMicrotask(()=>this.onload());}
    });
    let ready=false;const pending=rasterizeAtmosphere("<svg/>",20,10,1,100).then(url=>{ready=true;return url;});
    await vi.waitFor(()=>expect(decode).toHaveBeenCalledOnce());expect(ready).toBe(false);
    resolve();expect(await pending).toBe("blob:test-2");expect(revoke).not.toHaveBeenCalledWith("blob:test-2");
    decode.mockRejectedValueOnce(new Error("decode failed"));
    await expect(rasterizeAtmosphere("<svg/>",20,10,1,100)).rejects.toThrow("decode failed");
    expect(revoke).toHaveBeenCalledWith("blob:test-4");
  });

  it("shares in-flight bakes while giving each consumer independently owned URLs",async()=>{
    const {create,draw}=setup();
    const [a,b]=await Promise.all([bakeAtmosphere('<svg/>','<svg/>',100,100,1,false,'shared'),bakeAtmosphere('<svg/>','<svg/>',100,100,1,false,'shared')]);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(a.dark).not.toBe(b.dark);expect(a.glow).not.toBe(b.glow);
    await bakeAtmosphere('<svg/>','<svg/>',100,100,1,false,'changed');
    expect(draw).toHaveBeenCalledTimes(4);
    expect(create).toHaveBeenCalledTimes(10);
  });

  it("does not retain rejected bakes in the shared cache",async()=>{
    const {fail}=setup();fail();
    await expect(bakeAtmosphere('<svg/>','<svg/>',10,10,1,false,'retry')).rejects.toThrow('bake failed');
    const {draw}=setup();
    await bakeAtmosphere('<svg/>','<svg/>',10,10,1,false,'retry');
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("retries unavailable glow images and embeds them before rasterizing", async () => {
    const {create} = setup();
    const fetch = vi.fn().mockResolvedValueOnce({ok:false}).mockResolvedValue({ok:true,blob:async()=>new Blob(["glow"])});
    vi.stubGlobal("fetch",fetch);
    vi.stubGlobal("FileReader",class {
      result="data:image/webp;base64,glow"; onload=()=>{};
      readAsDataURL(){queueMicrotask(()=>this.onload());}
    });
    const svg='<svg><image href="/repo/11_Mapy/bojove/ovl/zar.webp"/></svg>';
    await expect(rasterizeAtmosphere(svg,10,10,1,100)).rejects.toThrow("Light image unavailable");
    await rasterizeAtmosphere(svg,10,10,1,100);
    expect(await (create.mock.calls[0][0] as Blob).text()).toContain('href="data:image/webp;base64,glow"');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("embeds sprite-alpha masks once per asset, and retries failed sprite requests",async()=>{
    const {create}=setup();
    const fetch=vi.fn().mockResolvedValueOnce({ok:false}).mockResolvedValue({ok:true,blob:async()=>new Blob(["sprite"])});
    vi.stubGlobal("fetch",fetch);
    vi.stubGlobal("FileReader",class {result="data:image/webp;base64,sprite";onload=()=>{};readAsDataURL(){queueMicrotask(()=>this.onload());}});
    const svg='<svg><image href="/repo/crate.webp"/><image href="/repo/crate.webp"/></svg>';
    await expect(rasterizeAtmosphere(svg,10,10,1,100)).rejects.toThrow("image unavailable");
    await rasterizeAtmosphere(svg,10,10,1,100);
    await rasterizeAtmosphere(svg,10,10,1,100);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await (create.mock.calls[0][0] as Blob).text()).not.toContain('/repo/crate.webp');
  });
});
