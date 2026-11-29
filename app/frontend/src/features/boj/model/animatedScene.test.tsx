import {expect,it,vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {act,create} from "react-test-renderer";
import {MapAnimatedScene,sceneObjectVisible,waterBounds,waterMask,flatSceneObject} from "../components/MapAnimatedScene";
import {setManifests} from "../components/MapV2Layers";
import type {MapV2} from "./mapV2";
import {viewportMaskStyle} from "../components/MapMotion";
import {MapPaintLayer} from "../components/MapAtmoLayers";
import * as raster from "./atmosphereRaster";

const map:MapV2={id:"large",nazev:"Test",podklad:"krypta",mrizka:Array(60).fill(".".repeat(80))};
it("batches only flat non-shadowing non-light props without duplicating artwork",()=>{
 const o={id:"decal",asset:"bones",x:4,y:4,w:1,h:1,z:-12,stin:false,anim:false as const};
 const a={id:"bones",nazev:"Kosti",src:"bones.webp"};
 expect(flatSceneObject(o,a)).toBe(true);
 expect(flatSceneObject({...o,stin:true},a)).toBe(false);
 expect(flatSceneObject(o,{...a,blend:"screen"})).toBe(false);
 expect(flatSceneObject(o,{...a,light:{bright:1,dim:1}})).toBe(false);
 expect(flatSceneObject({...o,anim:"ohen"},a)).toBe(false);
 setManifests({bones:a},{});
 const html=renderToStaticMarkup(<MapAnimatedScene map={{...map,objekty:[o]}} view={{x:0,y:0,k:1}} lights={false}>{null}</MapAnimatedScene>);
 expect(html).toContain("data-flat-props");expect(html.match(/href="\/repo\/11_Mapy\/bones.webp"/g)).toHaveLength(1);
 expect(renderToStaticMarkup(<MapAnimatedScene map={map} view={{x:0,y:0,k:1}} lights={false}>{null}</MapAnimatedScene>)).not.toContain("data-flat-props");
});
it("bounds water compositing to the wet region rather than the full map",()=>{
 expect(waterBounds(map)).toBeUndefined();
 const wet={...map,malba:[{id:"pool",t:"melka-voda",p:[[20,10],[25,15]] as [number,number][],poly:true,b:1,o:1,h:1}]};
 expect(waterBounds(wet)).toEqual({left:480,top:240,width:120,height:120});
 const html=renderToStaticMarkup(<MapAnimatedScene map={wet} view={{x:0,y:0,k:1}} lights={false}>{null}</MapAnimatedScene>);
 expect(decodeURIComponent(waterMask(wet,waterBounds(wet)))).toContain('width="120" height="120" viewBox="480 240 120 120"');
 expect(html).toContain("data-animated-fx-canvas");
 expect(html).not.toContain("map-dom-water");
 expect(waterBounds({...map,mrizka:["..~.","...."]})).toEqual({left:48,top:0,width:24,height:24});
});
it("culls only sprites wholly outside the viewport, including rotation and glow margins",()=>{
 const view={x:0,y:0,k:1},viewport={width:400,height:300};
 expect(sceneObjectVisible(4,4,1,1,view,24,viewport)).toBe(true);
 expect(sceneObjectVisible(60,50,1,1,view,24,viewport)).toBe(false);
 expect(sceneObjectVisible(-1,4,2,3,view,24,viewport)).toBe(true);
 expect(sceneObjectVisible(60,50,1,1,{x:-1400,y:-1100,k:1},24,viewport)).toBe(true);
 expect(sceneObjectVisible(60,50,1,1,view,24)).toBe(true);
});
it("masks the viewport once with map-aligned non-repeating fog while panning and zooming",()=>{
 expect(viewportMaskStyle(undefined,{x:0,y:0,k:1},1920,1440)).toEqual({});
 expect(viewportMaskStyle("fog.png",{x:-230,y:80,k:.9},1920,1440,48)).toEqual({maskImage:'url("fog.png")',maskSize:"3456px 2592px",maskPosition:"-230px 80px",maskRepeat:"no-repeat"});
 const html=renderToStaticMarkup(<MapAnimatedScene map={map} view={{x:-230,y:80,k:.9}} visibilityMask="fog.png" lights={false}>{null}</MapAnimatedScene>);
 expect(html).toMatch(/class="map-animated-scene"[^>]*mask-image/);
 expect(html).not.toMatch(/class="map-scene-board"[^>]*mask-image/);
});
it("uses bounded SVG viewports for static screen overlays and retains missing-art fallback",()=>{
 setManifests({fx:{id:"fx",nazev:"FX",src:"fx.webp",blend:"screen"}},{});
 const m={...map,objekty:[{id:"fx1",asset:"fx",x:20,y:20,w:3,h:2},{id:"missing",asset:"unknown",x:2,y:2,w:1,h:1}]};
 const html=renderToStaticMarkup(<MapAnimatedScene map={m} view={{x:0,y:0,k:1}} lights={false}>{null}</MapAnimatedScene>);
 expect(html).toContain("viewBox=");expect(html).toContain("mix-blend-mode:screen");expect(html).toContain('fill="#8a6a44"');
 expect(html).not.toContain('width="1920" height="1440" style="mix-blend-mode:screen"');
});
it("bakes the complete raster scene once, including base art and floor blends",async()=>{
 setManifests({fire:{id:"fire",nazev:"Oheň",src:"fire.webp",anim:"ohen"},floor:{id:"floor",nazev:"Prach",src:"dust.webp",blend:"multiply"}},{});
 const m={...map,objekty:[{id:"f",asset:"fire",x:3,y:3,w:1,h:1},{id:"d",asset:"floor",x:5,y:5,w:2,h:2}]};
 let tree:ReturnType<typeof create>;await act(async()=>{tree=create(<MapAnimatedScene raster map={m} view={{x:0,y:0,k:1}} lights={false}><rect fill="gray"/></MapAnimatedScene>);});
 expect(tree!.root.findAllByProps({"data-static-surface":"scene"})).toHaveLength(1);
 expect(tree!.root.findAllByProps({"data-animated-fx-canvas":true})).toHaveLength(1);
 expect(JSON.stringify(tree!.toJSON())).toContain('multiply');
 expect(JSON.stringify(tree!.toJSON())).not.toContain('map-dom-sprite');act(()=>tree!.unmount());
});
it("rebakes the floor when textures arrive after the asset manifest without changing the map",async()=>{
 const assets={},m={...map,malba:[{id:"floor",t:"late-floor",p:[[0,0],[3,0],[3,3]] as [number,number][],poly:true,b:1,o:1,h:1}]};
 const sources:string[]=[],bake=vi.spyOn(raster,"rasterizeAtmosphere").mockImplementation(async source=>{sources.push(source);return "blob:late-floor";});
 let tree:ReturnType<typeof create>|undefined;
 try{
  setManifests(assets,{});
  await act(async()=>{tree=create(<MapAnimatedScene raster map={m} view={{x:0,y:0,k:1}} lights={false}><MapPaintLayer map={m}/></MapAnimatedScene>);});
  expect(sources.length).toBeGreaterThan(0);expect(sources[sources.length-1]).not.toContain("late-floor.webp");
  await act(async()=>{setManifests(assets,{"late-floor":{id:"late-floor",nazev:"Pozdní dlažba",src:"late-floor.webp",cells:6}});});
  expect(sources[sources.length-1]).toContain('href="/repo/11_Mapy/late-floor.webp"');
  await act(async()=>{setManifests(assets,{});});
  expect(sources[sources.length-1]).not.toContain("late-floor.webp");
 }finally{act(()=>tree?.unmount());bake.mockRestore();setManifests({},{});}
});
