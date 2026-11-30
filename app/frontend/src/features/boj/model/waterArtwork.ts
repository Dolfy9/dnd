import type {MapV2} from "./mapV2";
import {terrainTexture} from "./terrainArt";

export const waterTexture=(id:string)=>/voda|melcina|more|vlny|water-deep/.test(id);
export function waterBounds(map:MapV2){
  const points:number[][]=[];
  map.mrizka.forEach((row,y)=>[...row].forEach((c,x)=>{if(waterTexture(map.textury?.[x+","+y]||terrainTexture(c,map.podklad)))points.push([x,y],[x+1,y+1]);}));
  for(const s of map.malba||[])if(waterTexture(s.t))for(const [x,y] of s.p){const pad=s.poly?0:s.b;points.push([x-pad,y-pad],[x+pad,y+pad]);}
  if(!points.length)return;
  const left=Math.max(0,Math.min(...points.map(p=>p[0]))*24),top=Math.max(0,Math.min(...points.map(p=>p[1]))*24);
  const width=Math.min((map.mrizka[0]?.length||1)*24,Math.max(...points.map(p=>p[0]))*24)-left,height=Math.min(map.mrizka.length*24,Math.max(...points.map(p=>p[1]))*24)-top;
  return width>0&&height>0?{left,top,width,height}:undefined;
}
export function waterMask(map:MapV2,bounds?:{left:number;top:number;width:number;height:number}){
  const shapes:string[]=[];
  map.mrizka.forEach((row,y)=>[...row].forEach((c,x)=>{if(waterTexture(map.textury?.[x+","+y]||terrainTexture(c,map.podklad)))shapes.push(`<rect x="${x*24}" y="${y*24}" width="24.5" height="24.5" fill="white"/>`);}));
  if(!shapes.length&&!map.malba?.some(s=>waterTexture(s.t)))return "";
  for(const s of map.malba||[]){
    if(!s.p.length||s.p.some(p=>!p.every(Number.isFinite)))continue;
    let d=s.p.map(([x,y],i)=>`${i?"L":"M"}${x*24},${y*24}`).join(" ")+(s.poly?"Z":s.p.length===1?"l.001,0":"");
    if(s.poly&&s.h<.5&&waterTexture(s.t)&&s.p.length>2){
      const mid=(a:number[],b:number[])=>`${(a[0]+b[0])*12},${(a[1]+b[1])*12}`;
      d="M"+mid(s.p[s.p.length-1],s.p[0])+s.p.map((p,i)=>`Q${p[0]*24},${p[1]*24} ${mid(p,s.p[(i+1)%s.p.length])}`).join("")+"Z";
    }
    const fill=waterTexture(s.t)?"white":"black";
    shapes.push(`<path d="${d}" fill="${s.poly?fill:"none"}" stroke="${s.poly?"none":fill}" stroke-width="${s.b*24}" stroke-linecap="round" stroke-linejoin="round" opacity="${Math.max(0,Math.min(1,s.o))}"/>`);
  }
  const W=(map.mrizka[0]?.length||1)*24,H=map.mrizka.length*24,{left=0,top=0,width=W,height=H}=bounds||{};
  return 'url("data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}"><mask id="m" maskUnits="userSpaceOnUse" x="${left}" y="${top}" width="${width}" height="${height}"><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="black"/>${shapes.join("")}</mask><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="white" mask="url(#m)"/></svg>`)+ '")';
}

export function waterPatches(map:MapV2,size=192){
  const bounds=waterBounds(map);if(!bounds||!Number.isFinite(size)||size<=0)return [];
  const patches=[];
  for(let top=Math.floor(bounds.top/size)*size;top<bounds.top+bounds.height;top+=size)for(let left=Math.floor(bounds.left/size)*size;left<bounds.left+bounds.width;left+=size)patches.push({left,top,width:Math.min(size,(map.mrizka[0]?.length||1)*24-left),height:Math.min(size,map.mrizka.length*24-top)});
  return patches;
}
