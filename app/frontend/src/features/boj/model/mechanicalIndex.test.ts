import {expect,it} from "vitest";
import maps from "../../../../../../11_Mapy/bojove_mapy.json";
import {objectsAt,cellInfo,type MapV2} from "./mapV2";
import {planMovement} from "../rules/movement";
import {defaultSettings} from "../rules/settings";
import type {StavBoje,Token} from "../types";

const catacombs=maps.mapy.find(m=>m.id==="katakomby-bezejmennych") as unknown as MapV2;
const brute=(map:MapV2,x:number,y:number)=>(map.objekty || []).filter(o=>{
  if(!o.blocks&&!o.cover&&!o.difficult)return false;
  const a=(o.rot || 0)*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),w=o.w*c+o.h*s,h=o.w*s+o.h*c;
  return x+.5>=o.x-w/2-.001&&x+.5<=o.x+w/2+.001&&y+.5>=o.y-h/2-.001&&y+.5<=o.y+h/2+.001;
});

it("indexuje otočené mechanické objekty katakomb shodně s úplným průchodem",()=>{
  for(let y=0;y<60;y++)for(let x=0;x<80;x++)expect(objectsAt(catacombs,x,y)).toEqual(brute(catacombs,x,y));
  const empty={...catacombs,objekty:[]};expect(objectsAt(empty,17,14)).toEqual([]);
  const revised={...empty,objekty:[{id:"o",asset:"x",x:17.5,y:14.5,w:1,h:1,blocks:true}]};
  expect(cellInfo(revised,17,14).blocksMove).toBe(true);
  expect(objectsAt({...revised,objekty:revised.objekty.map(o=>({...o,blocks:false}))},17,14)).toEqual([]);
  expect(objectsAt({...empty,objekty:[{...revised.objekty[0],x:NaN}]},17,14)).toEqual([]);
});

it("zachová plány katakomb v dosahu, za Dash, přes waypointy i do zdi",()=>{
  const token={id:"t",x:17,y:14,s:1,speed:30,fly:0,swim:0,side:"druzina",effects:[],cond:[],spent:{}} as unknown as Token;
  const S={tok:[token],ord:[token.id],turn:0,round:1,eco:{},zones:[],teren:{},dvere:{}} as unknown as StavBoje;
  const mechanical={...catacombs,objekty:catacombs.objekty?.filter(o=>o.blocks||o.cover||o.difficult)};
  for(const mode of ["pravidla","nuceny","teleport"] as const)for(const target of [[18,14],[24,14],[60,46],[0,0],[-1,0]] as [number,number][])for(const waypoints of [[],[[18,14]]] as [number,number][][]){
    const expected=planMovement(S,mechanical,token,waypoints,target,mode,defaultSettings(),Infinity);
    expect(planMovement(S,catacombs,token,waypoints,target,mode,defaultSettings())).toEqual(expected);
  }
});
