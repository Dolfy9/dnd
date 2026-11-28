import { createContext, memo, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rasterizeAtmosphere } from "../model/atmosphereRaster";

let queue: Promise<unknown> = Promise.resolve();
export const StaticRasterReady = createContext(true);

export const StaticMapSurface = memo(function StaticMapSurface({ revision, width, height, children, name }: {
  revision: string; width: number; height: number; children: ReactNode; name: string;
}) {
  const source = useMemo(() => renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>{children}</svg>), [revision, width, height]);
  const [bitmap, setBitmap] = useState<{ source: string; url: string }>();
  const ready = useContext(StaticRasterReady);
  useEffect(() => {
    if (!ready) return;
    let active = true, owned: string | undefined;
    const task=queue.then(()=>active?rasterizeAtmosphere(source, width, height, 1, ["grid-details","flat-props"].includes(name)?2048:1024):undefined);
    queue=task.catch(()=>{});
    task.then(url => {
      if(!url)return;
      if (!active) { URL.revokeObjectURL(url); return; }
      owned = url; setBitmap({ source, url });
    }).catch(() => {});
    return () => { active = false; if (owned) URL.revokeObjectURL(owned); };
  }, [source, width, height, ready]);
  return <g data-static-surface={name} data-surface-baked={bitmap?.source === source}>
    {bitmap?.source === source ? <image href={bitmap.url} width={width} height={height} preserveAspectRatio="none" /> : children}
  </g>;
});
