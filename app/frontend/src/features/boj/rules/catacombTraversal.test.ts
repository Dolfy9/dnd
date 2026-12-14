import { expect, it } from "vitest";
// @ts-ignore vitest node env
import { execFileSync } from "node:child_process";
import { migrateMap, type MapV2 } from "../model/mapV2";
import { migrate } from "./migrate";
import { movementCosts, planMovement } from "./movement";
import { defaultSettings } from "./settings";

const PY = (globalThis as { process?: { platform?: string } }).process?.platform === "win32" ? "python" : "python3";

it("routes a one-cell token from the entrance to every crypt and across every diagonal/octagon junction",()=>{
  const script="import sys,json;sys.path.insert(0,'../../tools');from mapa_katakomby import generate;a=[];m=generate(a);print(json.dumps({'map':m,'rooms':a}))";
  const data=JSON.parse(execFileSync(PY,["-c",script],{encoding:"utf8"})) as {map:MapV2;rooms:{name:string;x:number;y:number}[]};
  const map=migrateMap(data.map),start=map.start!.druzina![0];
  const S=migrate({tok:[{id:"probe",nazev:"Průzkumník",side:"druzina",s:1,x:start[0],y:start[1],hp:20,max:20,speed:30}],zones:[],teren:{},dvere:Object.fromEntries(map.steny!.filter(w=>w.typ==="door").map(w=>[w.id,true]))});
  const token=S.tok[0],settings=defaultSettings(),costs=movementCosts(S,map,token,Infinity,settings);
  expect(data.rooms).toHaveLength(34);
  expect(data.rooms.filter(r=>costs[`${r.x},${r.y}`]===undefined)).toEqual([]);
  const junctions:[number,number][][]=[[[25,18],[36,28]],[[37,29],[49,22]],[[36,30],[30,38]],[[29,39],[38,46]],[[38,46],[49,45]],[[22,30],[31,35]],[[35,29],[39,29]],[[35,45],[39,45]],[[27,21],[31,21]],[[43,5],[47,5]]];
  for(const [a,b] of junctions){
    const mover={...token,x:a[0],y:a[1]},state={...S,tok:[mover]};
    const plan=planMovement(state,map,mover,[],b,"pravidla",settings);
    expect(plan.blocked,`${a} → ${b}`).toBeNull();
    expect(plan.path[plan.path.length-1]).toEqual(b);
    expect(plan.path.length).toBeLessThan(Math.hypot(b[0]-a[0],b[1]-a[1])*2+5);
  }
},30000);
