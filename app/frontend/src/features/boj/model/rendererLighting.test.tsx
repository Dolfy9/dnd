import {expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {LightingLayer} from "../components/MapLayers";
import {contactShadowPlan,ContactShadowArtwork} from "../components/MapContactShadows";
import {PublicIlluminationMask} from "../components/MapAtmoLayers";
import type {AssetEntry} from "../../mapeditor/assets/manifest";
import type {StavBoje} from "../types";
import type {MapObject,MapV2} from "./mapV2";

const map:MapV2={id:"m",nazev:"M",podklad:"krypta",mrizka:["...."],atmosfera:{amb:.36,barva:"#101522"}};
const state={tok:[],lights:[],zones:[],lightLevel:"dark"} as unknown as StavBoje;
const object:MapObject={id:"o",asset:"box",x:2,y:.5,w:1,h:1,anim:false};
const assets:Record<string,AssetEntry>={box:{id:"box",nazev:"Bedna",src:"box.webp"},flame:{id:"flame",nazev:"Oheň",src:"flame.webp",anim:"ohen"},decal:{id:"decal",nazev:"Mech",src:"moss.webp",blend:"multiply"}};

it("vyhladí taktickou mřížku a nenechá druhou vrstvu znovu zatemnit atmosféru",()=>{
  for(const dm of [true,false]){
    const html=renderToStaticMarkup(<LightingLayer S={state} map={map} px={24} W={4} H={1} dm={dm}/>);
    expect(html).toContain('stdDeviation="19.200000000000003"');
    expect(html).toContain('opacity="0.12"');
    expect(.36*(1-.12)).toBeGreaterThan(.3);
  }
  const legacy=renderToStaticMarkup(<LightingLayer S={state} map={{...map,atmosfera:undefined} as MapV2} px={24} W={4} H={1} dm={false}/>);
  expect(legacy).toContain('opacity="0.78"');
  expect(renderToStaticMarkup(<LightingLayer S={{...state,lightLevel:"bright"}} map={map} px={24} W={4} H={1} dm={false}/>)).toBe("");
  const mask=renderToStaticMarkup(<PublicIlluminationMask id="public" illumination={{"0,0":"bright","1,0":"dim","bad":"bright"}} width={96} height={24}/>);
  expect(mask).toContain('<feGaussianBlur');expect(mask).toContain('filter="url(#publicsoft)"');expect(mask).not.toContain('NaN');
});

it("vykreslí měkký směrový stín s tmavým kontaktem a průhledným koncem",()=>{
  const plan=contactShadowPlan({...map,objekty:[{...object,vyska:3}],svetla:[{id:"l",x:.5,y:.5,bright:20,dim:10,stiny:true}]},assets);
  expect(plan[0].to[0]).toBeGreaterThan(object.x);expect(plan[0].opacity).toBeGreaterThan(.38);
  const html=renderToStaticMarkup(<ContactShadowArtwork plan={plan} width={96} height={24}/>);
  expect(html).toContain('<feGaussianBlur');expect(html).toContain('offset="1" stop-color="black" stop-opacity="0"');
  expect(contactShadowPlan({...map,objekty:[]},assets)).toEqual([]);
});
