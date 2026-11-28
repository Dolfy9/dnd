import { expect, it } from "vitest";
import { crossedFreeWalls, nearbyWalls, segmentsIntersect, wallIndex, type MapWall } from "./mapV2";

it("indexes arbitrary walls conservatively at negative coordinates and bucket boundaries",()=>{
  const walls:MapWall[]=Array.from({length:100},(_,i)=>({id:String(i),a:[i%10*4-20,Math.floor(i/10)*4-20],b:[i%10*4-16,Math.floor(i/10)*4-17],typ:"wall"}));
  const idx=wallIndex(walls);
  for(let x=-24;x<=24;x+=3)for(let y=-24;y<=24;y+=3){
    const a:[number,number]=[x,y],b:[number,number]=[x+7,y-3];
    expect(new Set(crossedFreeWalls(idx,a,b))).toEqual(new Set(walls.filter(w=>segmentsIntersect(a,b,w.a,w.b))));
  }
  expect(nearbyWalls(idx,[-20,-20]).length).toBeLessThan(walls.length);
  expect(nearbyWalls(idx,[NaN,0])).toEqual([]);expect(nearbyWalls(wallIndex([]),[0,0])).toEqual([]);
});
