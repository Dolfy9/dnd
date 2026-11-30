import {expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {elevationBands,elevationShadow,footprintPath} from "./elevationArtwork";
import {ElevationArtwork,ElevationLabels} from "../components/ElevationArtwork";
import type {MapV2} from "./mapV2";

const map:MapV2={id:"m",nazev:"M",podklad:"krypta",mrizka:["....",".S..","...."]};
it("spojí buňky bez vnitřních hran, zaoblí konkávní obrys a zachová otvory",()=>{
  const cells=new Set(["0,0","1,0","2,0","0,1","2,1","0,2","1,2","2,2"]),path=footprintPath(cells);
  expect(path.match(/M/g)).toHaveLength(2);expect(path).toContain("Q");
  expect(footprintPath(new Set(["0,0","1,0"])).match(/Q/g)).toHaveLength(4);
  expect(footprintPath(new Set(["0,0","1,1"])).match(/M/g)).toHaveLength(2);
  expect(footprintPath(new Set(["0,0","1,0","0,1"])).match(/Q/g)).toHaveLength(6);
  expect(footprintPath(new Set())).toBe("");expect(footprintPath(new Set(["bad"]))).toBe("");
});
it("odliší kladné a záporné terasy, škáluje stíny a nemění mechanická data",()=>{
  const m={...map,vyska:{"0,0":5,"1,0":10,"2,0":-5,"3,0":-15}},before=JSON.stringify(m);
  expect(elevationBands(m).map(b=>[b.height,b.difference])).toEqual([[5,5],[10,5],[-5,5],[-15,10]]);
  const html=renderToStaticMarkup(<ElevationArtwork map={m}/>);
  expect(html).toContain('fill-rule="evenodd"');expect(html).toContain('clip-rule="evenodd"');expect(html).toContain('data-elevation-height="-15"');expect(html).toContain('<feGaussianBlur');expect(html).not.toContain('<text');expect(html).toContain('width="28"');
  expect(renderToStaticMarkup(<ElevationLabels map={m}/>)).toContain('+10 ft');
  expect(renderToStaticMarkup(<ElevationLabels map={m}/>)).toContain('-15 ft');
  const lightMap={...m,svetla:[{id:"l",x:0,y:0,bright:20,dim:10}]};
  expect(elevationShadow(lightMap,5,0,5).dx).toBeGreaterThan(0);
  expect(elevationShadow(lightMap,5,0,20).dx).toBeGreaterThan(elevationShadow(lightMap,5,0,5).dx);
  expect(JSON.stringify(m)).toBe(before);
});
it("prázdná nebo chybná výška nepřidá výtvarnou vrstvu",()=>{
  expect(renderToStaticMarkup(<ElevationArtwork map={map}/>)).toBe("");
  expect(elevationBands({...map,vyska:{"0,0":NaN,"bad":10,"1,0":0}})).toEqual([]);
});
it("přenechá zatopený záporný okraj vodnímu obrysu bez změny kladných teras",()=>{
  const m={...map,mrizka:[".~~."],vyska:{"0,0":5,"1,0":-5}},before=JSON.stringify(m);
  const html=renderToStaticMarkup(<ElevationArtwork map={m}/>);
  expect(html).toMatch(/data-elevation-height="-5" mask="url\(#[^"]+dryledges\)"/);
  expect(html).toContain('data-elevation-height="5"><defs>');
  expect(JSON.stringify(m)).toBe(before);
});
