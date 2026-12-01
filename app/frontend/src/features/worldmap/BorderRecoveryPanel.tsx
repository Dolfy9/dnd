import { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import { LocateFixed } from "lucide-react";
import { territoryRings, type Area, type Border, type Point, type Territory } from "./audit";
import { contourOffset, findBorderGaps, rebuildTerritories, territoryArea, type Connection } from "./borderRecovery";
import type { WorldPlace } from "./places";

const emptyCoast: Area[] = [];
type Props = {
  map: L.Map; height: number; borders: Border[]; coasts?: Area[]; territories: Territory[];
  places: WorldPlace[]; disabled: boolean; accept: (connections: Connection[]) => void;
  apply: (territories: Territory[]) => void;
};
const format = (value: number) => value.toLocaleString("cs", { maximumFractionDigits: 2 });

export default function BorderRecoveryPanel({ map, height, borders, coasts = emptyCoast, territories, places, disabled, accept, apply }: Props) {
  const gaps = useMemo(() => findBorderGaps(borders, coasts), [borders, coasts]);
  const [rejected, setRejected] = useState<string[]>([]);
  const visible = useMemo(() => gaps.connections.filter(p => !rejected.includes(p.id)), [gaps, rejected]);
  const [preview, setPreview] = useState<{ result: ReturnType<typeof rebuildTerritories>; borders: Border[];
    coasts: Area[]; territories: Territory[]; places: WorldPlace[] }>();
  const [focused, setFocused] = useState<number>();
  const result = preview?.borders === borders && preview.coasts === coasts && preview.territories === territories &&
    preview.places === places ? preview.result : undefined;
  const toLL = ([x, y]: Point): L.LatLngTuple => [height - y, x];
  const zoom = (p: Point) => map.setView(toLL(p), Math.min(map.getMaxZoom(), Math.max(map.getZoom(), 3)), { animate: false });
  const focusConnection = (p: Connection) => zoom([(p.from.point[0] + p.to[0]) / 2, (p.from.point[1] + p.to[1]) / 2]);
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const ll = ([x, y]: Point): L.LatLngTuple => [height - y, x];
    for (const end of gaps.ends) {
      L.circleMarker(ll(end.point), { radius: 4, color: "#ffe4a0", fillColor: "#c44f25", fillOpacity: 1, weight: 2,
        interactive: false, className: "world-gap-end" }).addTo(group);
    }
    for (const p of visible) {
      L.polyline([ll(p.from.point), ll(p.to)], { color: "#37ddf2", weight: 4, opacity: .95, dashArray: "6 5",
        interactive: false, className: "world-gap-proposal" }).addTo(group);
    }
    if (result && focused !== undefined) {
      for (const [z, color, className] of [[territories[focused], "#ef9144", "world-recovery-old"],
        [result.territories[focused], "#33dbe5", "world-recovery-new"]] as const) {
        L.polygon(territoryRings(z).map(r => r.map(ll)), { color, className, fillOpacity: .13, dashArray: "6 4",
          fillRule: "evenodd", interactive: false, smoothFactor: 0 }).addTo(group);
      }
    }
    return () => { group.remove(); };
  }, [map, height, gaps, visible, result, focused, territories]);

  return <>
    <div className="world-tool-kicker">OTEVŘENÉ KONCE · NÁVRHY SPOJENÍ</div>
    <p>Otevřené konce: {gaps.ends.length} · Návrhy: {visible.length}</p>
    <p>Modrá čárkovaná čára je návrh, ne uložená hranice. Přijaté čáry můžeš upravit v nástroji Linie.</p>
    <button className="me-btn sm" disabled={disabled || !visible.length} onClick={() => accept(visible)}>Přijmout všechny návrhy</button>
    <ol className="world-audit-list">
      {visible.map(p => <li key={p.id}>
        <b>{p.from.label}</b>
        <small>→ {p.target.line === -1 ? "Pobřeží" : borders[p.target.line].pozn || `Hranice ${p.target.line + 1}`} · {format(p.length)} px</small>
        <div>
          <button className="me-btn sm" aria-label={`Přiblížit návrh: ${p.from.label}`} onClick={() => focusConnection(p)}><LocateFixed size={14} /></button>
          <button className="me-btn sm" disabled={disabled} onClick={() => accept([p])}>Přijmout</button>
          <button className="me-btn sm" disabled={disabled} onClick={() => setRejected(old => [...old, p.id])}>Odmítnout</button>
        </div>
      </li>)}
    </ol>
    {!!rejected.length && <button className="me-btn sm" onClick={() => setRejected([])}>Zobrazit odmítnuté návrhy</button>}
    <details>
      <summary>Otevřené konce ({gaps.ends.length})</summary>
      <ol className="world-audit-list">{gaps.ends.map(e => <li key={e.id}>
        <button className="me-btn sm" onClick={() => zoom(e.point)}><LocateFixed size={14} />{e.label} · {e.point.map(format).join(", ")}</button>
      </li>)}</ol>
    </details>
    <div className="world-tool-kicker">OBNOVA ÚZEMÍ</div>
    <button className="me-btn sm" disabled={disabled} onClick={() => {
      const result = rebuildTerritories(territories, borders, coasts, places);
      const first = result.territories.findIndex((z, i) => z !== territories[i]);
      setFocused(first < 0 ? undefined : first);
      setPreview({ result, borders, coasts, territories, places });
    }}>Obnovit území z hranic</button>
    {result && <>
      <p>Obnovitelná území: {result.rebuilt} · Vynechané plochy: {result.skipped.length}. Oranžová: původní obrys. Modrá: návrh.</p>
      <button className="me-btn sm" disabled={disabled || !result.rebuilt} onClick={() => apply(result.territories)}>Použít obrysy v konceptu</button>
      <ol className="world-audit-list">{result.territories.map((z, i) => z === territories[i] ? null : <li key={i}>
        <button className="me-btn sm" aria-pressed={focused === i} onClick={() => {
          setFocused(i);
          const p = places.find(p => p.typ === "zeme" && p.nazev === z.nazev);
          if (p) map.setView(toLL([p.x, p.y]), Math.min(map.getMaxZoom(), 1), { animate: false });
        }}>{z.nazev}</button>
        <small>{format(territoryArea(territories[i]))} → {format(territoryArea(z))} px² · Odchylka: {format(contourOffset(territories[i], z) ?? 0)} px</small>
      </li>)}</ol>
      <details>
        <summary>Vynechané plochy ({result.skipped.length})</summary>
        <ol className="world-audit-list">{result.skipped.map((face, i) => <li key={i}>
          <button className="me-btn sm" onClick={() => zoom(face.point)}><LocateFixed size={14} />
            {face.labels.join(", ") || "Bez popisku"} · {format(face.area)} px²{face.reason && ` · ${face.reason}`}</button>
        </li>)}</ol>
      </details>
    </>}
  </>;
}
