import type {MapWall} from "./mapV2";

type Point=[number,number];
type Edge={a:string;b:string};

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
  const position=(k:string)=>points.get(k)!.map(n=>n*px).join(" ");
  const walk=(start:string,first:number)=>{
    let at=start,index=first,path=`M${position(start)}`;
    while(!used.has(index)){
      used.add(index);const edge=edges[index];at=edge.a===at?edge.b:edge.a;
      if(at===start){path+="Z";break;}
      path+=`L${position(at)}`;
      const next=adjacent.get(at)!;
      if(next.length!==2)break;
      index=next.find(i=>!used.has(i)) ?? index;
    }
    paths.push(path);
  };
  for(const [k,indices] of adjacent)if(indices.length!==2)for(const i of indices)if(!used.has(i))walk(k,i);
  edges.forEach((edge,i)=>{if(!used.has(i))walk(edge.a,i);});
  return {path:paths.join(""),junctions:[...adjacent].filter(([,indices])=>indices.length>2).map(([k])=>points.get(k)!.map(n=>n*px) as Point)};
}
