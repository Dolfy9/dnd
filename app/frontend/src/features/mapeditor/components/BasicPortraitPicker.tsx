import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get } from "../../../api";

type Portrait = { path: string; name: string };
type Catalog = Record<string, Portrait[]>;
const pageSize = 24;
export const portraitUrl = (path: string) => "/repo/" + path.split("/").map(encodeURIComponent).join("/");

export function BasicPortraitPicker({ value, onChange }: { value?: string; onChange: (path?: string) => void }) {
  const catalog = useQuery({ queryKey: ["basic-portraits"], queryFn: () => get<Catalog>("/api/map/bojove/zakladni/portrety"), staleTime: 300_000 });
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [page, setPage] = useState(0);
  const entries = Object.entries(catalog.data ?? {});
  const results = entries.flatMap(([label, portraits]) => group && group !== label ? [] :
    portraits.filter(p => p.name.toLocaleLowerCase("cs").includes(search.trim().toLocaleLowerCase("cs")))
      .map(p => ({ ...p, group: label })));
  const shown = results.slice(page * pageSize, (page + 1) * pageSize);
  return <fieldset className="basic-portraits">
    <legend>Portrét žetonu</legend>
    <div className="basic-portrait-filters">
      <input className="inp" type="search" aria-label="Hledat portrét" placeholder="Hledat portrét…" value={search}
        onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
        onChange={e => { setSearch(e.target.value); setPage(0); }} />
      <select className="inp" aria-label="Skupina portrétů" value={group}
        onChange={e => { setGroup(e.target.value); setPage(0); }}>
        <option value="">Všechny skupiny</option>
        {entries.map(([label]) => <option key={label}>{label}</option>)}
      </select>
    </div>
    <button type="button" className="me-btn" aria-pressed={!value} onClick={() => onChange()}>Bez portrétu</button>
    {value && <img className="basic-portrait-selected" src={portraitUrl(value)} alt="Vybraný portrét" />}
    {catalog.isPending && <p role="status">Načítám portréty…</p>}
    {catalog.isError && <p role="alert">Portréty se nepodařilo načíst. <button type="button" className="me-btn" onClick={() => void catalog.refetch()}>Zkusit znovu</button></p>}
    {catalog.data && !results.length && <p role="status">Žádný portrét neodpovídá hledání.</p>}
    <div className="basic-portrait-results">
      {shown.map(p => <button type="button" key={p.path} className="me-btn" aria-pressed={p.path === value} onClick={() => onChange(p.path)}>
        <img src={portraitUrl(p.path)} alt="" loading="lazy" />
        <span>{p.name}<small>{p.group}</small></span>
      </button>)}
    </div>
    {results.length > pageSize && <div className="basic-portrait-filters">
      <button type="button" className="me-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Předchozí</button>
      <span>{page + 1} / {Math.ceil(results.length / pageSize)}</span>
      <button type="button" className="me-btn" disabled={(page + 1) * pageSize >= results.length} onClick={() => setPage(page + 1)}>Další</button>
    </div>}
  </fieldset>;
}
