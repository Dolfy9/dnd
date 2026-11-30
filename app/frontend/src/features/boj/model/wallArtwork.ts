import type {MapWall} from "./mapV2";

type Point=[number,number];
type Edge={a:string;b:string};

function simplify(points:Point[],tolerance:number):Point[]{
  if(points.length<3)return points;
  const a=points[0],b=points[points.length-1],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  let distance=0,index=0;
  for(let i=1;i<points.length-1;i++){
    const p=points[i],t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
    const d=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
    if(d>distance){distance=d;index=i;}
  }
  return distance<=tolerance?[a,b]:[...simplify(points.slice(0,index+1),tolerance).slice(0,-1),...simplify(points.slice(index),tolerance)];
}

export function wallArtwork(walls:MapWall[],type:"wall"|"half",px=24){
  const points=new Map<string,Point>(),edges:Edge[]=[],adjacent=new Map<string,number[]>(),seen=new Set<string>();
  const key=(p:Point)=>p.map(n=>Math.round(n*1e6)/1e6).join(",");
  for(const wall of walls){
    if(wall.typ!==type||![...wall.a,...wall.b].every(Number.isFinite))continue;
    const a=key(wall.a),b=key(wall.b),id=[a,b].sort().join("|");
    if(a===b||seen.has(id))continue;
    seen.add(id);points.set(a,wall.a);points.set(b,wall.b);
    const i=edges.push({a,b})-1;
    for(const k of [a,b])adjacent.set(k,[...(adjacent.get(k)||[]),i]);
  }
  const used=new Set<number>(),paths:string[]=[];
  const walk=(start:string,first:number)=>{
    let at=start,index=first,closed=false;const chain=[points.get(start)!];
    while(!used.has(index)){
      used.add(index);const edge=edges[index];at=edge.a===at?edge.b:edge.a;
      chain.push(points.get(at)!);
      if(at===start){closed=true;break;}
      const next=adjacent.get(at)!;
      if(next.length!==2)break;
      index=next.find(i=>!used.has(i)) ?? index;
    }
    const outline=simplify(chain,.08);
    if(closed)outline.pop();
    paths.push(outline.map((p,i)=>`${i?"L":"M"}${p.map(n=>n*px).join(" ")}`).join("")+(closed?"Z":""));
  };
  for(const [k,indices] of adjacent)if(indices.length!==2)for(const i of indices)if(!used.has(i))walk(k,i);
  edges.forEach((edge,i)=>{if(!used.has(i))walk(edge.a,i);});
  return {path:paths.join(""),junctions:[...adjacent].filter(([,indices])=>indices.length>2).map(([k])=>points.get(k)!.map(n=>n*px) as Point)};
}
