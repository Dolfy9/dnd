import { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import { LocateFixed } from "lucide-react";
import { territoryRings, type Area, type Border, type Point, type Territory } from "./audit";
import { contourOffset, findBorderGaps, prepareTerritoryRecovery, territoryArea, type Connection } from "./borderRecovery";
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
  const [preview, setPreview] = useState<{ recovery: ReturnType<typeof prepareTerritoryRecovery>; borders: Border[];
    coasts: Area[]; territories: Territory[]; places: WorldPlace[] }>();
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [focused, setFocused] = useState<number>();
  const [previewError, setPreviewError] = useState(false);
  const [skippedFilter, setSkippedFilter] = useState("");
  const recovery = preview?.borders === borders && preview.coasts === coasts && preview.territories === territories &&
    preview.places === places ? preview.recovery : undefined;
  const result = useMemo(() => recovery?.preview(selected), [recovery, selected]);
  const changes = result?.territories.flatMap((z, index) => {
    if (z === territories[index] || result.overrides.some(option => option.index === index)) return [];
    const before = territoryArea(territories[index]), after = territoryArea(z);
    return [{ z, index, before, after, offset: contourOffset(territories[index], z) ?? 0 }];
  }).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)) ?? [];
  const isSignificant = (change: typeof changes[number]) => Math.abs(change.after - change.before) >= change.before * .01 || change.offset >= 2;
  const skipped = result?.skipped.filter(face => !skippedFilter || (face.reason || "Bez přiřazení") === skippedFilter)
    .sort((a, b) => b.area - a.area) ?? [];
  const toLL = ([x, y]: Point): L.LatLngTuple => [height - y, x];
  const zoom = (p: Point) => map.setView(toLL(p), Math.min(map.getMaxZoom(), Math.max(map.getZoom(), 3)), { animate: false });
  const focusConnection = (p: Connection) => zoom([(p.from.point[0] + p.to[0]) / 2, (p.from.point[1] + p.to[1]) / 2]);
  const focusTerritory = (index: number) => {
    setFocused(index);
    const label = places.find(p => p.typ === "zeme" && p.nazev === territories[index].nazev);
    if (label) map.setView(toLL([label.x, label.y]), Math.min(map.getMaxZoom(), 1), { animate: false });
  };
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
        [result.overrides.find(option => option.index === focused)?.contour ?? result.territories[focused],
          "#33dbe5", "world-recovery-new"]] as const) {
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
      setPreviewError(false);
      try {
        const recovery = prepareTerritoryRecovery(territories, borders, coasts, places);
        const first = recovery.baseline.territories.findIndex((z, i) => z !== territories[i]);
        setFocused(first < 0 ? undefined : first);
        setSelected(new Set());
        setPreview({ recovery, borders, coasts, territories, places });
      } catch {
        setPreview(undefined);
        setPreviewError(true);
      }
    }}>Obnovit území z hranic</button>
    {previewError && <p className="world-editor-error" role="alert">Náhled obnovy se nepodařilo spočítat. Obrysy zůstaly beze změny.</p>}
    {result && <>
      <p>Obnovitelná území: {result.rebuilt} · Vynechané plochy: {result.skipped.length}. Oranžová: původní obrys. Modrá: návrh.</p>
      <button className="me-btn sm" disabled={disabled || !result.rebuilt ||
        result.overrides.some(option => selected.has(option.index) && !option.impact && !option.error)}
        onClick={() => apply(result.territories)}>Použít obrysy v konceptu</button>
      {!!result.overrides.length && <>
        <h3>Nejdřív zkontrolovat: blokované a sporné obrysy</h3>
        <ol className="world-audit-list">{result.overrides.map(({ index, impact, error }) => <li key={index}>
          <button className="me-btn sm" aria-pressed={focused === index}
            onClick={() => focusTerritory(index)}>{territories[index].nazev}</button>
          <label className="world-recovery-opt-in"><input type="checkbox" checked={selected.has(index)}
            disabled={disabled || (!impact && !selected.has(index))}
            aria-label={`Použít i tak: ${territories[index].nazev}`}
            onChange={e => {
              const next = new Set(selected);
              if (e.target.checked) next.add(index);
              else next.delete(index);
              setSelected(next);
              focusTerritory(index);
            }} /> Použít i tak</label>
          {impact ? <>
            <small>Původní → nová plocha: {format(impact.before)} → {format(impact.after)} px²
              · Zachováno: {format(impact.coverage)} %</small>
            {impact.transfers.map(({ name, area }) => <small key={`to-${name}`}>Přejde k území {name}: {format(area)} px²</small>)}
            {impact.fromNeighbours.map(({ name, area }) => <small key={`from-${name}`}>Převezme od území {name}: {format(area)} px²</small>)}
            {impact.unassigned > 1e-6
              ? <small><strong>Pozor: bez území zůstane {format(impact.unassigned)} px² pevniny.</strong></small>
              : <small>Bez území nezůstane žádná pevnina.</small>}
          </> : error ? <small className="world-editor-error" role="alert">{error}</small>
            : <small>Tento návrh nelze použít bez překryvu území.</small>}
        </li>)}</ol>
      </>}
      {[true, false].map(significant => {
        const group = changes.filter(change => isSignificant(change) === significant);
        return !!group.length && <details key={String(significant)} open={significant || undefined}>
          <summary>{significant ? "Výrazné změny (alespoň 1 % plochy nebo 2 px)" : "Drobné odchylky"} ({group.length})</summary>
          <ol className="world-audit-list">{group.map(({ z, index, before, after, offset }) => <li key={index}>
            <button className="me-btn sm" aria-pressed={focused === index} onClick={() => focusTerritory(index)}>{z.nazev}</button>
            <small>{format(before)} → {format(after)} px² · {after >= before ? "+" : "−"}{format(Math.abs(after - before))} px² · Odchylka: {format(offset)} px</small>
          </li>)}</ol>
        </details>;
      })}
      <details>
        <summary>Vynechané plochy ({result.skipped.length})</summary>
        <label>Důvod vynechání<select value={skippedFilter} onChange={e => setSkippedFilter(e.target.value)}>
          <option value="">Všechny důvody</option>
          {[...new Set(result.skipped.map(face => face.reason || "Bez přiřazení"))].map(reason => <option key={reason}>{reason}</option>)}
        </select></label>
        <ol className="world-audit-list">{skipped.map((face, i) => <li key={i}>
          <button className="me-btn sm" onClick={() => zoom(face.point)}><LocateFixed size={14} />
            {face.labels.join(", ") || "Bez popisku"} · {format(face.area)} px²{face.reason && ` · ${face.reason}`}</button>
        </li>)}</ol>
      </details>
    </>}
  </>;
}
