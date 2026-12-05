import { memo, type ComponentPropsWithoutRef, type ReactNode } from "react";
import {MapRouteLayer} from "../../boj/components/MapRouteLayer";
import type { MapV2 } from "../../boj/model/mapV2";
import { TerenLayer } from "../../boj/components/MapLayers";
import { MapObjectLayer, MapTextureLayer, MapWallLayer, PX } from "../../boj/components/MapV2Layers";
import { MapPaintLayer, MapAtmosphereLayer, MapAtmosphereArtwork } from "../../boj/components/MapAtmoLayers";
import { MapWeatherLayer } from "../../boj/components/MapMotion";

export const MapPreview = memo(function MapPreview({ map, staticLighting=false, showWeather=false, children, surface, doors }: { map: MapV2; staticLighting?:boolean; showWeather?:boolean; children?: ReactNode; surface?: ComponentPropsWithoutRef<"svg">; doors?: Record<string, boolean> }) {
  const W = (map.mrizka[0]?.length || 1)*PX, H = map.mrizka.length*PX;
  return <svg xmlns="http://www.w3.org/2000/svg" className="me-map-preview" viewBox={`0 0 ${W} ${H}`} aria-label={map.nazev} {...surface}>
    {map.obrazek && <image href={`/repo/11_Mapy/${map.obrazek}`} width={W} height={H} preserveAspectRatio="none" />}
    <TerenLayer map={map} px={PX} illustration={!!map.obrazek} />
    <MapTextureLayer map={map} /><MapPaintLayer map={map} /><MapWallLayer map={map} doors={doors} />
    <MapRouteLayer map={map}/><MapObjectLayer map={map} />{staticLighting ? <MapAtmosphereArtwork map={map} doors={doors} animated={false}/> : <MapAtmosphereLayer map={map} doors={doors} animated={false} />}
    {showWeather && !!map.pocasi?.typ && <foreignObject width={W} height={H} pointerEvents="none" aria-hidden="true">
      <MapWeatherLayer map={map} />
    </foreignObject>}
    {children}
  </svg>;
});
