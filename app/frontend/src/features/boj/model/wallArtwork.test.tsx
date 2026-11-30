import {afterEach,expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {wallArtwork} from "./wallArtwork";
import {MapWallLayer,setManifests} from "../components/MapV2Layers";
import type {MapV2,MapWall} from "./mapV2";

afterEach(()=>setManifests({},{}));
const wall=(id:string,a:[number,number],b:[number,number],typ:MapWall["typ"]="wall"):MapWall=>({id,a,b,typ});

it("spojí obrácené úsečky a diagonály do jediné lomené čáry bez vnitřních konců",()=>{
  const walls=[wall("a",[0,0],[1,0]),wall("b",[1,1],[1,0]),wall("c",[1,1],[2,2])];
  expect(wallArtwork(walls,"wall")).toEqual({path:"M0 0L24 0L24 24L48 48",junctions:[]});
});
it("uzavře smyčku, sloučí větvení v masce a nemění vstupní zdi",()=>{
  const walls=[wall("a",[0,0],[1,0]),wall("b",[1,0],[1,1]),wall("c",[1,1],[0,0])];
  const before=JSON.stringify(walls);expect(wallArtwork(walls,"wall").path).toBe("M0 0L24 0L24 24Z");expect(JSON.stringify(walls)).toBe(before);
  const branch=wallArtwork([...walls,wall("d",[1,0],[2,0])],"wall");
  expect(branch.junctions).toEqual([[24,0]]);expect(branch.path.match(/M/g)).toHaveLength(2);
});
it("nepřemosťuje dveře, nemíchá polozdi a vynechá prázdné, duplicitní a neplatné úseky",()=>{
  const walls=[wall("a",[0,0],[1,0]),wall("duplicate",[1,0],[0,0]),wall("zero",[2,0],[2,0]),wall("bad",[NaN,0],[3,0]),wall("door",[1,0],[2,0],"door"),wall("b",[2,0],[3,0]),wall("half",[3,0],[4,0],"half")];
  expect(wallArtwork(walls,"wall").path).toBe("M0 0L24 0M48 0L72 0");
  expect(wallArtwork(walls,"half").path).toBe("M72 0L96 0");expect(wallArtwork([],"wall")).toEqual({path:"",junctions:[]});
});
it("kreslí jednu světově mapovanou kamennou výplň s AO a hranou; dveře a mříž zůstanou zarovnané",()=>{
  setManifests({gate:{id:"gate",nazev:"Mříž",src:"gate.webp"}},{"kat-wall-top":{id:"kat-wall-top",nazev:"Zdivo",src:"wall.webp",cells:4}});
  const map:MapV2={id:"m",nazev:"M",podklad:"krypta",mrizka:["......"],steny:[wall("a",[0,0],[1,0]),wall("b",[1,0],[2,1]),{...wall("gate",[2,1],[3,1],"door"),art:"gate"},wall("c",[3,1],[4,1])]};
  const before=JSON.stringify(map);
  for(const open of [false,true]){
    const html=renderToStaticMarkup(<svg><MapWallLayer map={map} doors={{gate:open}}/></svg>);
    expect(html.match(/data-wall-texture/g)).toHaveLength(1);expect(html).toContain('patternUnits="userSpaceOnUse"');expect(html).toContain('width="96" height="96"');
    expect(html).toContain('stroke-linejoin="miter"');expect(html).toContain('stroke-miterlimit="2"');expect(html).toContain('stroke-linecap="butt"');expect(html).toContain('data-wall-bevel');expect(html).toContain('data-wall-ao');
    expect(html).toContain('radius="2.4"');expect(html).toContain('flood-opacity=".85"');expect(html).toContain('color-interpolation-filters="sRGB"');
    expect(html).toContain('data-door="gate"');expect(html).toContain('translate(48,24) rotate(0)');expect(html).toContain(`data-door-open="${open}"`);expect(html).toContain('gate.webp');
  }
  expect(JSON.stringify(map)).toBe(before);
  expect(renderToStaticMarkup(<MapWallLayer map={{...map,steny:[]}}/>)).toBe("");
  const other=renderToStaticMarkup(<MapWallLayer map={{...map,podklad:"mesto"}}/>);
  expect(other).toContain('stroke-linejoin="round"');expect(other).toContain('flood-opacity=".3"');
  expect(other.match(/<rect data-wall-texture[^>]+>/)?.[0]).not.toContain("filter=");
});
it("vyhladí drobné odchylky řetězu, ale zachová rohy, dveře a původní kolizní data",()=>{
  const walls=[wall("a",[0,0],[1,.04]),wall("b",[1,.04],[2,0]),wall("c",[2,0],[2,2]),wall("door",[2,2],[3,2],"door")],before=JSON.stringify(walls);
  expect(wallArtwork(walls,"wall").path).toBe("M0 0L48 0L48 48");
  expect(JSON.stringify(walls)).toBe(before);
});
