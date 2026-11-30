import {expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {waterBounds,waterMask,waterPatches} from "./waterArtwork";
import {waterReflections} from "./waterReflections";
import {WaterDiffuseMask,WaterSurface} from "../components/WaterSurface";
import {MapAtmosphereArtwork} from "../components/MapAtmoLayers";
import type {MapV2} from "./mapV2";

const map:MapV2={id:"m",nazev:"M",podklad:"krypta",mrizka:["....",".~~.","...."]};
it("překryje vodu autorskou texturou, mokrým břehem, pěnou a hloubkou",()=>{
  expect(waterBounds(map)).toEqual({left:24,top:24,width:48,height:24});expect(waterPatches(map)).toHaveLength(1);
  const html=renderToStaticMarkup(<WaterSurface map={map} texture={{id:"kat-water-deep",nazev:"Voda",src:"deep.webp",cells:4}} ledgeTexture={{id:"rock",nazev:"Skála",src:"rock.webp",cells:4}}/>);
  expect(html).toContain('/repo/11_Mapy/deep.webp');expect(html).toContain('operator="erode"');expect(html).toContain('operator="dilate"');expect(html).toContain('stdDeviation="10"');
  expect(html).toContain('radius="19"');expect(html).toContain('feComponentTransfer');expect(html).toContain('#52b8a7');
  expect(html).toContain('/repo/11_Mapy/rock.webp');expect(html).toContain('radius="4.5"');
  const crypt=renderToStaticMarkup(<WaterSurface map={{...map,id:"katakomby-bezejmennych"}}/>);
  expect(crypt).toContain('#60948f');expect(crypt).toContain('slope="2.25"');expect(crypt).not.toContain('#52b8a7');
  const mask=renderToStaticMarkup(<WaterDiffuseMask id="water" map={map}/>);expect(mask).toContain('data-water-diffuse-mask');expect(mask).toContain('0 0 0 .94 0');
  const lights=renderToStaticMarkup(<MapAtmosphereArtwork map={{...map,svetla:[{id:"l",x:1,y:1,bright:5,dim:5}]}}/>);
  expect(lights.match(/mask="url\(#.*?ground\)"/g)?.length).toBeGreaterThanOrEqual(2);
});
it("respektuje polygonální vodu a následné přemalování zemí",()=>{
  const m={...map,malba:[{id:"water",t:"kat-water-deep",p:[[0,0],[3,1],[1,2]] as [number,number][],poly:true,b:1,h:1,o:1},{id:"land",t:"dlazba",p:[[1,1],[2,1],[2,2]] as [number,number][],poly:true,b:1,h:1,o:1}]};
  const svg=decodeURIComponent(waterMask(m));expect(svg).toContain('M0,0 L72,24 L24,48Z');expect(svg).toContain('fill="black"');
  expect(waterBounds({...map,mrizka:["...."],malba:[m.malba[0]]})).toBeDefined();
  const organic=decodeURIComponent(waterMask({...m,malba:[{...m.malba[0],h:.2}]}));
  expect(organic).toContain('Q');expect(organic).not.toContain('L72,24');
});
it("odlesky patří jen blízkým zapnutým zdrojům a respektují překážky",()=>{
  const m={...map,svetla:[{id:"near",x:1,y:1,bright:10,dim:10,color:"#ffcc88"},{id:"off",x:1,y:1,bright:10,dim:10,zap:false},{id:"far",x:200,y:200,bright:10,dim:10},{id:"bad",x:NaN,y:1,bright:10,dim:10}],steny:[{id:"w",a:[2,0] as [number,number],b:[2,3] as [number,number],typ:"wall" as const}]};
  const before=JSON.stringify(m),lights=waterReflections(m,{});expect(lights).toHaveLength(1);expect(lights[0].clip!.length).toBeGreaterThan(2);expect(lights[0].color).toBe('#ffcc88');expect(JSON.stringify(m)).toBe(before);
  expect(waterReflections({...map,objekty:[{id:"o",asset:"candle",x:1,y:1,w:1,h:1}]},{candle:{id:"candle",nazev:"Svíce",src:"c.webp",light:{bright:10,dim:10}}})).toHaveLength(1);
});
it("suchá a chybná mapa nepřidá vodu nebo efekty",()=>{
  const dry={...map,mrizka:["...."]};expect(waterMask(dry)).toBe("");expect(waterBounds(dry)).toBeUndefined();expect(waterPatches(dry)).toEqual([]);expect(waterPatches(map,0)).toEqual([]);expect(waterReflections(dry,{})).toEqual([]);expect(renderToStaticMarkup(<WaterSurface map={dry}/>)).toBe("");
});
