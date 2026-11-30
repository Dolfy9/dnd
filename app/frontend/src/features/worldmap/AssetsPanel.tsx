import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, Plus, Search, Trash2, Unlock } from "lucide-react";
import type { ArtLayer, WorldSymbol } from "./audit";
import { atlasId } from "./editorId";

export type AtlasAsset = { id: string; name: string; group: string; image: string };
export const atlasAssetMime = "application/x-montelien-asset";
export const defaultArtLayer: ArtLayer = { id: "ilustrace", nazev: "Ilustrace atlasu", viditelna: true, zamcena: false, kryti: 1 };
export const symbolLayer = (s: WorldSymbol) => s.vrstva ?? defaultArtLayer.id;
const searchText = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("cs");
export function filterAssets(catalog: AtlasAsset[], group: string, query: string) {
  return catalog.filter(asset => (!group || asset.group === group) && searchText(asset.name + " " + asset.group).includes(searchText(query.trim())));
}

export default function AssetsPanel({ catalog, active, select, selected, edit, remove, layers, layerId, chooseLayer, setLayers, disabled, mode }:
  { catalog: AtlasAsset[]; active: string; select: (id: string) => void; selected?: WorldSymbol; edit: (patch: Partial<WorldSymbol>) => void;
    remove: () => void; layers: ArtLayer[]; layerId: string; chooseLayer: (id: string) => void;
    setLayers: (layers: ArtLayer[]) => void; disabled: boolean; mode: "assets" | "layers" }) {
  const [query, setQuery] = useState(""), [category, setCategory] = useState("");
  const groups = [...new Set(catalog.map(asset => asset.group))];
  const update = (id: string, patch: Partial<ArtLayer>) => setLayers(layers.map(l => l.id === id ? { ...l, ...patch } : l));
  const reorder = (i: number, d: number) => {
    const copy = [...layers];
    [copy[i], copy[i + d]] = [copy[i + d], copy[i]];
    setLayers(copy);
  };
  if (mode === "layers") return <>
    <div className="world-tool-kicker">VIDITELNOST · ZÁMEK · KRYTÍ</div>
    <p>Vybraná vrstva přijímá nové ilustrace. Vyšší vrstvy překrývají nižší.</p>
    <div className="world-layer-stack">{layers.map((l, i) => ({ l, i })).reverse().map(({ l, i }) =>
      <section key={l.id} className={l.id === layerId ? "active" : ""}>
        <div className="world-layer-row">
          <button type="button" onClick={() => chooseLayer(l.id)} aria-pressed={l.id === layerId}>{l.nazev}</button>
          <button type="button" title="Viditelnost" aria-label={`Viditelnost: ${l.nazev}`} aria-pressed={l.viditelna} disabled={disabled} onClick={() => update(l.id, { viditelna: !l.viditelna })}>{l.viditelna ? <Eye size={15} /> : <EyeOff size={15} />}</button>
          <button type="button" title="Zámek" aria-label={`Zámek: ${l.nazev}`} aria-pressed={l.zamcena} disabled={disabled} onClick={() => update(l.id, { zamcena: !l.zamcena })}>{l.zamcena ? <Lock size={15} /> : <Unlock size={15} />}</button>
          <button type="button" aria-label="Přesunout výše" disabled={disabled || i === layers.length - 1} onClick={() => reorder(i, 1)}><ArrowUp size={14} /></button>
          <button type="button" aria-label="Přesunout níže" disabled={disabled || i === 0} onClick={() => reorder(i, -1)}><ArrowDown size={14} /></button>
        </div>
        <label className="world-layer-opacity">Krytí {Math.round(l.kryti * 100)} % <input aria-label={`Krytí: ${l.nazev}`} type="range" min={0} max={1} step={.05} value={l.kryti}
          disabled={disabled} onChange={e => update(l.id, { kryti: Number(e.target.value) })} /></label>
        {l.id === layerId && <label>Název vrstvy<input className="inp" value={l.nazev} disabled={disabled} onChange={e => update(l.id, { nazev: e.target.value })} /></label>}
      </section>
    )}</div>
    <button className="me-btn sm" type="button" disabled={disabled} onClick={() => {
      const id = atlasId();
      setLayers([...layers, { ...defaultArtLayer, id, nazev: `Vrstva ${layers.length + 1}` }]);
      chooseLayer(id);
    }}><Plus size={15} /> Přidat vrstvu</button>
  </>;
  const filtered = filterAssets(catalog, category, query);
  const locked = selected && layers.find(l => l.id === symbolLayer(selected))?.zamcena;
  return <>
    <div className="world-tool-kicker">KNIHOVNA ATLASU · {catalog.length} ILUSTRACÍ</div>
    <label className="world-asset-search"><Search size={15} /><input className="inp" aria-label="Hledat ilustraci" placeholder="Hrad, hora, zřícenina…" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="world-asset-filters"><button aria-pressed={!category} onClick={() => setCategory("")}>Vše</button>
      {groups.map(group => <button key={group} aria-pressed={category === group} onClick={() => setCategory(group)}>{group}</button>)}</div>
    <div className="world-asset-grid">{filtered.map(asset => <button key={asset.id} type="button" draggable={!disabled} disabled={disabled}
      aria-pressed={active === asset.id} onClick={() => select(active === asset.id ? "" : asset.id)}
      onDragStart={e => { e.dataTransfer.setData(atlasAssetMime, asset.id); e.dataTransfer.effectAllowed = "copy"; }}>
      <img src={asset.image} alt="" draggable={false} loading="lazy" /><span>{asset.name}</span>
    </button>)}</div>
    {!filtered.length && <p>Žádná ilustrace neodpovídá hledání.</p>}
    <p>{active ? "Klikni nebo klepni do mapy. Na počítači můžeš ilustraci také přetáhnout." : "Vyber ilustraci z knihovny nebo klikni na označený objekt v mapě."}</p>
    {selected && <section className="world-asset-transform">
      <strong>{catalog.find(a => a.id === selected.typ)?.name ?? selected.typ}</strong>
      <small>{Math.round(selected.x)}, {Math.round(selected.y)} px</small>
      <fieldset disabled={disabled || locked}>
        <label>Velikost {Math.round((selected.m ?? 1) * 100)} %<input type="range" min={.15} max={5} step={.05} value={selected.m ?? 1} onChange={e => edit({ m: Number(e.target.value) })} /></label>
        <label>Otočení {selected.rot ?? 0}°<input type="range" min={-180} max={180} value={selected.rot ?? 0} onChange={e => edit({ rot: Number(e.target.value) })} /></label>
        <label>Vrstva<select value={symbolLayer(selected)} onChange={e => edit({ vrstva: e.target.value })}>
          {layers.map(l => <option key={l.id} value={l.id} disabled={l.zamcena}>{l.nazev}</option>)}
        </select></label>
        <button className="me-btn sm" type="button" onClick={remove}><Trash2 size={14} /> Odstranit ilustraci</button>
      </fieldset>
    </section>}
  </>;
}
