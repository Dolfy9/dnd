import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MapPreview } from "./MapPreview";
import { sourceMap } from "../../boj/model/sourceState";
import type { MapV2 } from "../../boj/model/mapV2";
import { basicEnvironmentMap } from "../state/basicMap";

const map:MapV2={id:"lit",nazev:"Osvětlená mapa",podklad:"dungeon",mrizka:["....","...."],atmosfera:{amb:.2,barva:"#101522"},svetla:[{id:"l",x:1,y:1,bright:5,dim:10,tvar:"kuzel",color:"#ff9944"}]};
describe("map preview export",()=>{
  it("includes light artwork and darkness holes in a synchronous static export",()=>{
    const svg=renderToStaticMarkup(<MapPreview map={map} staticLighting/>);
    expect(svg).toContain('data-light-shape="kuzel"');
    expect(svg).toContain("#ff9944");
    expect(svg).toContain("<mask");
    expect(svg).toContain("<use");
    expect(svg).not.toContain("blob:");
  });
  it("keeps live thumbnails baked and handles an empty, fully lit export",()=>{
    expect(renderToStaticMarkup(<MapPreview map={map}/>)).toContain('data-atmosphere-baked="false"');
    const svg=renderToStaticMarkup(<MapPreview map={{...map,svetla:[],atmosfera:undefined}} staticLighting/>);
    expect(svg).not.toContain("<mask");
    expect(svg).not.toContain("<use");
  });
  it("renders a shared open door and removes light artwork for a switched-off light", () => {
    const withDoor: MapV2 = { ...map, steny: [{ id: "d", typ: "door", a: [1, 0], b: [1, 1] }] };
    const before = renderToStaticMarkup(<MapPreview map={withDoor} staticLighting />);
    expect(before).toContain('data-door-open="false"');
    expect(before).toContain('data-light-shape="kuzel"');
    const after = renderToStaticMarkup(<MapPreview map={sourceMap(withDoor, { l: false })} doors={{ d: true }} staticLighting />);
    expect(after).toContain('data-door-open="true"');
    expect(after).not.toContain('data-light-shape="kuzel"');
    expect(withDoor.svetla?.[0].zap).toBeUndefined();
  });
  it("uses the shared weather and illuminates lights against a night map without changing the map defaults", () => {
    const base: MapV2 = { ...map, atmosfera: { amb: 1, barva: "#101522" }, pocasi: { typ: "snih" } };
    expect(basicEnvironmentMap(base)).toBe(base);
    const night = basicEnvironmentMap(base, { weather: "dest", daytime: "night" });
    const svg = renderToStaticMarkup(<MapPreview map={night} staticLighting showWeather />);
    expect(svg).toContain('data-map-weather="dest"');
    expect(svg).toContain('fill="#0b1230" opacity="0.8200000000000001"');
    expect(svg).toContain('data-light-shape="kuzel"');
    const clear = basicEnvironmentMap(base, { weather: "" });
    expect(renderToStaticMarkup(<MapPreview map={clear} staticLighting showWeather />)).not.toContain("data-map-weather");
    expect(base.pocasi?.typ).toBe("snih");
    expect(base.atmosfera?.amb).toBe(1);
  });
});
