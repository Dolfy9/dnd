import type {MapV2} from "./mapV2";
import {objectLights} from "./sourceState";
import type {AssetEntry} from "../../mapeditor/assets/manifest";

type Point=[number,number];
const key=([x,y]:Point)=>`${x},${y}`;
export function footprintPath(cells:Set<string>,px=24,radius=.3):string {
  const edges=new Map<string,{a:Point;b:Point;dir:number}[]>();
  for(const cell of cells){
    const [x,y]=cell.split(",").map(Number);
    if(!Number.isFinite(x)||!Number.isFinite(y))continue;
    const corners:Point[]=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]];
    const neighbors=[[x,y-1],[x+1,y],[x,y+1],[x-1,y]];
    corners.forEach((a,dir)=>{if(cells.has(neighbors[dir].join(",")))return;const list=edges.get(key(a))||[];list.push({a,b:corners[(dir+1)%4],dir});edges.set(key(a),list);});
  }
  const paths:string[]=[];
  while(edges.size){
    let edge=edges.values().next().value![0];const start=key(edge.a),points:Point[]=[];
    do{
      points.push(edge.a);const list=edges.get(key(edge.a))!;list.splice(list.indexOf(edge),1);if(!list.length)edges.delete(key(edge.a));
      if(key(edge.b)===start)break;
      const next=edges.get(key(edge.b));if(!next?.length)break;
      const dir=edge.dir;
      edge=[...next].sort((a,b)=>((a.dir-dir+3)%4)-((b.dir-dir+3)%4))[0];
    }while(true);
    const simple=points.filter((p,i)=>{const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];return (p[0]-a[0])*(b[1]-p[1])!==(p[1]-a[1])*(b[0]-p[0]);});
    if(simple.length<3)continue;
    const corners=simple.map((p,i)=>{
      const a=simple[(i+simple.length-1)%simple.length],b=simple[(i+1)%simple.length];
      const la=Math.hypot(a[0]-p[0],a[1]-p[1]),lb=Math.hypot(b[0]-p[0],b[1]-p[1]),r=Math.min(radius,la/2,lb/2);
      return {p:p.map(n=>n*px),a:p.map((n,k)=>(n+(a[k]-n)*r/la)*px),b:p.map((n,k)=>(n+(b[k]-n)*r/lb)*px)};
    });
    paths.push(`M${corners[0].a.join(",")}`+corners.map(c=>`L${c.a.join(",")}Q${c.p.join(",")} ${c.b.join(",")}`).join("")+"Z");
  }
  return paths.join("");
}

export function elevationBands(map:MapV2){
  const entries=Object.entries(map.vyska||{}).filter(([k,v])=>/^\d+,\d+$/.test(k)&&Number.isFinite(v)&&v!==0);
  return [1,-1].flatMap(sign=>{
    let previous=0;
    return [...new Set(entries.filter(([,v])=>v*sign>0).map(([,v])=>Math.abs(v)))].sort((a,b)=>a-b).map(depth=>{
      const cells=new Set(entries.filter(([,v])=>v*sign>=depth).map(([k])=>k)),difference=depth-previous;previous=depth;
      return {height:depth*sign,difference,path:footprintPath(cells)};
    });
  });
}

export function elevationShadow(map:MapV2,x:number,y:number,depth:number,assets:Record<string,AssetEntry>={}){
  const lights=[...(map.svetla||[]),...objectLights(map,assets)].filter(l=>l.zap!==false&&(l.bright+l.dim)>0);
  const strength=(l:typeof lights[number])=>(l.intenzita??1)*(l.bright+l.dim)/(1+(l.x-x)**2+(l.y-y)**2);
  const main=[...lights].sort((a,b)=>strength(b)-strength(a))[0];
  const angle=main?Math.atan2(y-main.y,x-main.x):55*Math.PI/180;
  const reach=Math.min(18,2+Math.sqrt(depth)*2);
  return {dx:Math.cos(angle)*reach,dy:Math.sin(angle)*reach};
}
