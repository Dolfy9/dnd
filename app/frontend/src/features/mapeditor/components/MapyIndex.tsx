/* /boj/mapy — přehled bojových map: karty s náhledy, hledání, nová, duplikovat, smazat. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Map as MapIcon, Plus, Copy, Trash2, Search, ArrowLeft } from "lucide-react";
import { ApiError, get, post, del } from "../../../api";
import { toast } from "../../../components/ui";
import type { MapV2 } from "../../boj/model/mapV2";
import { useAssetManifest, useTextureManifest } from "../assets/manifest";
import { setManifests } from "../../boj/components/MapV2Layers";
import { MapPreview } from "./MapPreview";
import { isEditor, useApp } from "../../../store";
import { EditorDialog } from "./EditorChrome";
import { playerPreviewMap } from "../state/editorUx";

const GROUND_LABELS: Record<string, string> = {
  mesto: "Město", krypta: "Krypta", les: "Les", ruiny: "Ruiny", reka: "Řeka", more: "Moře",
  pristav: "Přístav", bazina: "Bažina", snih: "Sníh", jeskyne: "Jeskyně", hory: "Hory",
  poust: "Poušť", plaz: "Pláž", dungeon: "Podzemí", jine: "Jiný podklad",
};

function useBattleMaps() {
  const { user, previewPlayer } = useApp();
  const canEdit = isEditor(user) && !previewPlayer;
  const query = useQuery({
    queryKey: ["map-data", user?.id, canEdit],
    queryFn: () => get<{ bojove_mapy: { id: string; data: MapV2 }[] }>("/api/map/data"),
  });
  const maps = query.data?.bojove_mapy ?? [];
  return { query, canEdit, maps: canEdit ? maps : maps.map(m => ({ ...m, data: playerPreviewMap(m.data, true) })) };
}

function BattleMapsStatus({ loading, retry }: { loading?: boolean; retry: () => void }) {
  return loading ? <p className="me-none" role="status">Načítám bojové mapy…</p> :
    <div className="me-none" role="alert">Bojové mapy se nepodařilo načíst. <button className="me-btn" onClick={retry}>Zkusit znovu</button></div>;
}

export function BattleMapViewer() {
  const { id } = useParams();
  const { query, maps } = useBattleMaps();
  const assets = useAssetManifest(), textures = useTextureManifest();
  useEffect(() => { if (assets.data && textures.data) setManifests(assets.data, textures.data); }, [assets.data, textures.data]);
  const map = maps.find(m => m.id === id)?.data;
  return <main className="me-index">
    <Link className="me-btn" to="/boj/mapy">Zpět na bojové mapy</Link>
    {query.isPending || query.isError ? <BattleMapsStatus loading={query.isPending} retry={() => void query.refetch()} /> :
      map ? <><h1>{map.nazev}</h1><Link className="me-btn" to={`/boj/mapa/${id}/zakladni`}>Základní režim</Link><MapPreview map={map} /></> :
        <h1 role="alert">Mapa nenalezena</h1>}
  </main>;
}

export default function MapyIndex() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const assets = useAssetManifest(), textures = useTextureManifest();
  useEffect(() => { if (assets.data && textures.data) setManifests(assets.data, textures.data); }, [assets.data, textures.data]);
  const [q, setQ] = useState("");
  const [delId, setDelId] = useState<string | null>(null);
  const { query, canEdit, maps } = useBattleMaps();
  const dependencies = useQuery({
    queryKey: ["battle-map-dependencies", delId],
    queryFn: () => get<{ boje: { id: string; name: string }[] }>(`/api/map/bojove/${delId}/zavislosti`),
    enabled: canEdit && !!delId, staleTime: 0,
  });
  const [action, setAction] = useState(false);
  const [actionError, setActionError] = useState("");
  const mapy = maps.map(r => r.data);
  const filtered = mapy.filter((m) => !q || (m.nazev || "").toLowerCase().includes(q.toLowerCase()));

  const mutate = async (error: string, run: () => Promise<void>) => {
    if (!canEdit || action) return;
    setAction(true);
    setActionError("");
    try { await run(); }
    catch (e) {
      setActionError(e instanceof ApiError && e.status === 409 ? e.message : error);
      if (delId) void dependencies.refetch();
    }
    finally { setAction(false); }
  };
  const nova = () => mutate("Mapu se nepodařilo vytvořit.", async () => {
    const r = await post<any>("/api/map/bojove", { nazev: `Nová mapa ${mapy.length + 1}` });
    qc.invalidateQueries({ queryKey: ["map-data"] });
    nav(`/boj/mapa/${r.id}`);
  });
  const dupl = (id: string) => mutate("Mapu se nepodařilo duplikovat.", async () => {
    await post(`/api/map/bojove/${id}/duplikat`, {});
    qc.invalidateQueries({ queryKey: ["map-data"] });
    toast("Mapa duplikována", "ok");
  });
  const smaz = (id: string) => mutate("Mapu se nepodařilo smazat.", async () => {
    await del(`/api/map/bojove/${id}`);
    qc.invalidateQueries({ queryKey: ["map-data"] });
    setDelId(null);
    toast("Mapa smazána", "ok");
  });

  return (
    <div className="me-index">
      <header className="me-index-head">
        <Link to="/boje" className="me-btn ghost"><ArrowLeft size={16} /> Správa bojů</Link>
        <h1><MapIcon size={20} /> Bojové mapy</h1>
        <span className="me-sp" />
        <div className="me-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hledat mapu…" /></div>
        {canEdit && <button className="me-btn primary" disabled={action || !query.isSuccess} onClick={nova}><Plus size={16} /> Nová mapa</button>}
      </header>
      {actionError && !delId && <p className="me-none" role="alert">{actionError}</p>}
      {query.isPending || query.isError ? <BattleMapsStatus loading={query.isPending} retry={() => void query.refetch()} /> :
      <div className="me-grid">
        {filtered.map((m) => {
          const W = m.mrizka?.[0]?.length || 1, H = m.mrizka?.length || 1;
          return (
            <div key={m.id} className="me-card">
              <Link to={`/boj/mapa/${m.id}`} className="me-thumb">
                <MapPreview map={m} />
              </Link>
              <div className="me-card-body">
                <Link to={`/boj/mapa/${m.id}`} className="me-card-name">{m.nazev}</Link>
                <div className="me-card-meta">{W}×{H} · {GROUND_LABELS[m.podklad] || "Jiný podklad"}{(m.steny?.length ? ` · ${m.steny.length} zdí` : "")}{(m.objekty?.length ? ` · ${m.objekty.length} obj.` : "")}</div>
                <div className="me-card-acts">
                  <Link className="me-btn sm" to={`/boj/mapa/${m.id}`}>{canEdit ? "Upravit" : "Prohlédnout"}</Link>
                  {canEdit && <><button className="me-btn sm ghost" title="Duplikovat" disabled={action} onClick={() => dupl(m.id)}><Copy size={14} /></button>
                  <button className="me-btn sm ghost danger" title="Smazat" disabled={action} onClick={() => { setActionError(""); setDelId(m.id); }}><Trash2 size={14} /></button></>}
                </div>
              </div>
            </div>
          );
        })}
        {!filtered.length && <p className="me-none">Žádná mapa{q ? " neodpovídá hledání" : ""}.</p>}
      </div>}
      {delId && canEdit && (
        <EditorDialog title="Smazat mapu?" initialFocus="[data-cancel]" onClose={() => { if (!action) setDelId(null); }}>
            <p>Mapa „{mapy.find((m) => m.id === delId)?.nazev}“ bude trvale odstraněna i s obrázkem.</p>
            {dependencies.isFetching && <p role="status">Ověřuji, které boje mapu používají…</p>}
            {dependencies.isError && <p role="alert">Závislosti se nepodařilo ověřit. <button className="me-btn" onClick={() => void dependencies.refetch()}>Zkusit znovu</button></p>}
            {!!dependencies.data?.boje.length && <><p>Nejdřív vyber jinou mapu v těchto bojích:</p>
              <ul>{dependencies.data.boje.map(b => <li key={b.id}><Link to={`/boj?boj=${encodeURIComponent(b.id)}`}>{b.name}</Link></li>)}</ul></>}
            {actionError && <p role="alert">{actionError}</p>}
            <div className="me-modal-acts">
              <button data-cancel className="me-btn ghost" disabled={action} onClick={() => setDelId(null)}>Zrušit</button>
              <button className="me-btn danger" disabled={action || dependencies.isFetching || !dependencies.isSuccess || !!dependencies.data.boje.length}
                onClick={() => smaz(delId)}><Trash2 size={15} /> Smazat</button>
            </div>
        </EditorDialog>
      )}
    </div>
  );
}
