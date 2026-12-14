/* Ovládání obrazovek hráčů (editor): výběr obsahu, živý náhled, opona, monitory. */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink, FileText, Image as ImageIcon, LayoutList, ListOrdered,
  Map as MapIcon, MonitorUp, Plus, ScrollText, Sparkles, Swords, Trash2, Upload,
} from "lucide-react";
import { ApiError, del, get, patch, post, put, search, upload } from "../../api";
import { confirmDialog, toast } from "../../components/ui";
import { openScreenWindow, screenQK, useDisplayChannel, useDisplayScreen } from "./api";
import { EMPTY_CONTENT, type DisplayContent, type DisplayMode, type DisplayScreen } from "./types";

interface BattleRow { id: string; name: string; status: string }
interface MapRow { id: string; name?: string; data?: { nazev?: string } }

const MODES: { mode: DisplayMode; label: string; icon: ReactNode }[] = [
  { mode: "prazdna", label: "Prázdná", icon: <Sparkles size={22} /> },
  { mode: "boj", label: "Boj", icon: <Swords size={22} /> },
  { mode: "iniciativa", label: "Iniciativa", icon: <ListOrdered size={22} /> },
  { mode: "mapa", label: "Mapa (základní režim)", icon: <MapIcon size={22} /> },
  { mode: "obrazek", label: "Obrázek", icon: <ImageIcon size={22} /> },
  { mode: "text", label: "Text", icon: <ScrollText size={22} /> },
  { mode: "stranka", label: "Stránka", icon: <FileText size={22} /> },
];

const imgSrc = (image: string) =>
  /^https?:\/\//.test(image) || image.startsWith("/repo/") ? image : `/repo/${image.replace(/^\/+/, "")}`;

interface ScreenDetails { screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number; width: number; height: number; label: string; isPrimary?: boolean }[] }

function MonitorPicker({ sid }: { sid: string }) {
  const [screens, setScreens] = useState<ScreenDetails["screens"] | null>(null);
  const [open, setOpen] = useState(false);
  const ask = async () => {
    if (!("getScreenDetails" in window)) return;
    try {
      const det = await (window as any).getScreenDetails() as ScreenDetails;
      setScreens(det.screens || []);
      setOpen(true);
    } catch {
      openScreenWindow(sid); // zamítnutí oprávnění → obyčejné popup
    }
  };
  return (
    <span className="obc-openwin">
      <button className="btn" onClick={() => ("getScreenDetails" in window ? ask() : openScreenWindow(sid))}
              title="Otevřít okno obrazovky (znovu použije stejné okno)">
        <MonitorUp size={14} /> Otevřít okno obrazovky
      </button>
      {open && screens && (
        <span className="obc-monitors">
          {screens.map((s, i) => (
            <button key={i} className="btn btn-ghost !text-xs"
              onClick={() => { openScreenWindow(sid, { left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight }); setOpen(false); }}>
              <ExternalLink size={12} /> {s.label || `Monitor ${i + 1}`} · {s.width}×{s.height}{s.isPrimary ? " · hlavní" : ""}
            </button>
          ))}
          <button className="btn btn-ghost !text-xs" onClick={() => setOpen(false)}>Zavřít</button>
        </span>
      )}
    </span>
  );
}

function ScreenTabs({ sid, pick }: { sid: string; pick: (id: string) => void }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const screens = useQuery({
    queryKey: ["display-screens"],
    queryFn: () => get<{ screens: DisplayScreen[] }>("/api/display"),
    refetchInterval: 10_000,
  });
  const addScreen = async () => {
    const name = newName.trim() || `Obrazovka ${(screens.data?.screens.length || 0) + 1}`;
    try {
      const r = await post<{ id: string }>("/api/display", { name });
      void qc.invalidateQueries({ queryKey: ["display-screens"] });
      setNewName(""); setAdding(false);
      pick(r.id);
    } catch (e) { toast(e instanceof ApiError ? e.message : "Chyba", "err"); }
  };
  const delScreen = async (id: string) => {
    if (!(await confirmDialog({ title: `Smazat obrazovku „${id}"?`, danger: true, okLabel: "Smazat" }))) return;
    try {
      await del(`/api/display/${id}`);
      void qc.invalidateQueries({ queryKey: ["display-screens"] });
      if (id === sid) pick("hlavni");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Chyba", "err"); }
  };
  return (
    <div className="obc-tabs">
      {(screens.data?.screens || []).map(s => (
        <button key={s.id} className={`obc-tab${s.id === sid ? " on" : ""}`} onClick={() => pick(s.id)}>
          <span className="obc-tab-name">{s.name || s.id}</span>
          <span className={`obc-conn${s.connected ? " ok" : ""}`}
                title={s.connected ? `${s.connected} připojeno` : "žádný displej"}>
            ● {s.connected || 0}
          </span>
          {s.id !== "hlavni" && (
            <span className="obc-tab-del" title="Smazat obrazovku" onClick={e => { e.stopPropagation(); void delScreen(s.id); }}>
              <Trash2 size={12} />
            </span>
          )}
        </button>
      ))}
      {adding ? (
        <span className="obc-tab">
          <input className="input obc-newname" autoFocus placeholder="Název obrazovky"
                 value={newName} onChange={e => setNewName(e.target.value)}
                 onKeyDown={e => { if (e.key === "Enter") void addScreen(); if (e.key === "Escape") setAdding(false); }} />
          <button className="btn btn-ghost !text-xs" onClick={addScreen}>Přidat</button>
        </span>
      ) : (
        <button className="obc-tab obr-tab-add" onClick={() => setAdding(true)} title="Nová obrazovka"><Plus size={14} /></button>
      )}
    </div>
  );
}

export default function ObrazovkaOvladani() {
  const qc = useQueryClient();
  const [sid, setSid] = useState("hlavni");
  const screenQ = useDisplayScreen(sid);
  const [draft, setDraft] = useState<DisplayContent>(EMPTY_CONTENT);
  const [dirty, setDirty] = useState(false);
  const server = screenQ.data?.content;
  const serverVersion = screenQ.data?.version;

  useEffect(() => {
    if (server && !dirty) setDraft(server);
  }, [server, dirty, serverVersion]);
  useEffect(() => setDirty(false), [sid]);

  // ovladač poslouchá kanál jako náhled: presence → refresh badgeů, state → refresh obsahu
  useDisplayChannel(sid, (event) => {
    if (event === "presence") void qc.invalidateQueries({ queryKey: ["display-screens"] });
    if (event === "state") {
      void qc.invalidateQueries({ queryKey: screenQK(sid) });
      void qc.invalidateQueries({ queryKey: ["display-screens"] });
    }
  }, undefined, true);

  // kamera PJ: lehký 3s poll stáří signálu, dokud obrazovka promítá boj/mapu v režimu "Podle PJ"
  const camPj = (server?.mode === "boj" || server?.mode === "mapa") && server?.options?.camera === "pj";
  useEffect(() => {
    if (!camPj) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: screenQK(sid) }), 3000);
    return () => clearInterval(t);
  }, [camPj, sid, qc]);

  const battles = useQuery({
    queryKey: ["battles-for-display"],
    queryFn: () => get<{ battles: BattleRow[] }>("/api/battles"),
    staleTime: 15_000,
  });
  const maps = useQuery({
    queryKey: ["maps-for-display"],
    queryFn: () => get<{ bojove_mapy: MapRow[] }>("/api/map/data"),
    staleTime: 60_000,
  });

  const save = async (next: DisplayContent) => {
    try {
      await put(`/api/display/${sid}`, next);
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ["display-screen", sid] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Uložení selhalo", "err");
    }
  };
  const applyPatch = async (body: Partial<DisplayContent>) => {
    try {
      await patch(`/api/display/${sid}`, body);
      setDraft(d => ({ ...d, ...body } as DisplayContent));
      void qc.invalidateQueries({ queryKey: ["display-screen", sid] });
    } catch (e) { toast(e instanceof ApiError ? e.message : "Chyba", "err"); }
  };
  const setDraftField = <K extends keyof DisplayContent>(key: K, value: DisplayContent[K]) => {
    setDirty(true);
    setDraft(d => ({ ...d, [key]: value }));
  };

  // klávesa B = opona (mimo textová pole)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.defaultPrevented || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key.toLowerCase() === "b") void applyPatch({ curtain: !draft.curtain });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, draft.curtain]);

  /* ---------- editory jednotlivých režimů ---------- */
  const battleSelect = (
    <label className="obc-field">
      <span>Boj</span>
      <select className="input" value={draft.battle_id}
              onChange={e => setDraftField("battle_id", e.target.value)}>
        <option value="">— vyber boj —</option>
        {(battles.data?.battles || []).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );

  const mapSelect = (
    <label className="obc-field">
      <span>Mapa</span>
      <select className="input" value={draft.map_id}
              onChange={e => setDraftField("map_id", e.target.value)}>
        <option value="">— vyber mapu —</option>
        {(maps.data?.bojove_mapy || []).map(m => (
          <option key={m.id} value={m.id}>{m.data?.nazev || m.name || m.id}</option>
        ))}
      </select>
    </label>
  );

  const optionChecks = (
    <div className="obc-opts">
      <label className="obc-check">
        <span>Rozložení iniciativy</span>
        <select className="input" value={draft.options.layout}
          onChange={e => {
            const o = { ...draft.options, layout: e.target.value as "vpravo" | "dole" };
            setDraftField("options", o);
            if (!dirty && draft.mode === "boj") void applyPatch({ options: o });
          }}>
          <option value="vpravo">vpravo</option>
          <option value="dole">dole</option>
        </select>
      </label>
      <label className="obc-check">
        <span>Kamera</span>
        <select className="input" value={draft.options.camera}
          onChange={e => {
            const o = { ...draft.options, camera: e.target.value as "pj" | "tah" | "cela" };
            setDraftField("options", o);
            if (!dirty && draft.mode === "boj") void applyPatch({ options: o });
          }}>
          <option value="pj">Podle PJ (sleduje tvou kameru)</option>
          <option value="tah">Sledovat tah</option>
          <option value="cela">Celá mapa</option>
        </select>
      </label>
      <label className="obc-check">
        <input type="checkbox" checked={draft.options.names}
          onChange={e => {
            const o = { ...draft.options, names: e.target.checked };
            setDraftField("options", o);
            if (!dirty && draft.mode === "boj") void applyPatch({ options: o });
          }} />
        <span>Jména žetonů</span>
      </label>
      <label className="obc-check">
        <input type="checkbox" checked={draft.options.hp}
          onChange={e => {
            const o = { ...draft.options, hp: e.target.checked };
            setDraftField("options", o);
            if (!dirty && (draft.mode === "boj" || draft.mode === "iniciativa")) void applyPatch({ options: o });
          }} />
        <span>Ukazovat zdraví (HP)</span>
      </label>
    </div>
  );

  // volby pro režim mapa: kamera jen pj/cela + jména
  const mapaOpts = (
    <div className="obc-opts">
      <label className="obc-check">
        <span>Kamera</span>
        <select className="input" value={draft.options.camera === "tah" ? "cela" : draft.options.camera}
          onChange={e => {
            const o = { ...draft.options, camera: e.target.value as "pj" | "cela" };
            setDraftField("options", o);
            if (!dirty && draft.mode === "mapa") void applyPatch({ options: o });
          }}>
          <option value="pj">Podle PJ (sleduje tvou kameru)</option>
          <option value="cela">Celá mapa</option>
        </select>
      </label>
      <label className="obc-check">
        <input type="checkbox" checked={draft.options.names}
          onChange={e => {
            const o = { ...draft.options, names: e.target.checked };
            setDraftField("options", o);
            if (!dirty && draft.mode === "mapa") void applyPatch({ options: o });
          }} />
        <span>Jména žetonů</span>
      </label>
    </div>
  );

  const [pageQ, setPageQ] = useState("");
  const [pageHits, setPageHits] = useState<{ path: string; title: string; secret?: boolean }[]>([]);
  useEffect(() => {
    if (pageQ.trim().length < 2) { setPageHits([]); return; }
    let live = true;
    void search(pageQ).then(r => {
      if (!live) return;
      const items = (r.groups?.["Stránky"] || []) as { path: string; title: string; secret?: boolean }[];
      setPageHits(items.filter(i => !i.secret));
    }).catch(() => {});
    return () => { live = false; };
  }, [pageQ]);

  const [uploadBusy, setUploadBusy] = useState(false);
  const onDropImage = async (file: File | undefined) => {
    if (!file || uploadBusy) return;
    setUploadBusy(true);
    try {
      const r = await upload<{ path: string }>("/api/media/upload?dir=06_Knihy_a_Dokumenty/obrazky&unique=1", file, file.name);
      setDraftField("image", r.path);
      toast("Nahráno", "ok");
    } catch (e) { toast(e instanceof ApiError ? e.message : "Nahrání selhalo", "err"); }
    finally { setUploadBusy(false); }
  };

  const scrollCtl = (
    <div className="obc-scroll">
      <span>Posun</span>
      <button className="btn !px-2 !py-0.5" onClick={() => void applyPatch({ scroll: Math.max(0, draft.scroll - 0.15) })}>▲</button>
      <input type="range" min={0} max={1} step={0.01} value={draft.scroll}
             onChange={e => void applyPatch({ scroll: Number(e.target.value) })} />
      <button className="btn !px-2 !py-0.5" onClick={() => void applyPatch({ scroll: Math.min(1, draft.scroll + 0.15) })}>▼</button>
      <span className="obc-scroll-val">{Math.round(draft.scroll * 100)} %</span>
    </div>
  );

  const editor = (
    <div className="obc-editor">
      <div className="obc-modes">
        {MODES.map(m => (
          <button key={m.mode} className={`obc-mode${draft.mode === m.mode ? " on" : ""}`}
                  onClick={() => setDraftField("mode", m.mode)}>
            {m.icon}<span>{m.label}</span>
          </button>
        ))}
      </div>

      {draft.mode === "prazdna" && (
        <label className="obc-field"><span>Podtitul</span>
          <input className="input" value={draft.title} onChange={e => setDraftField("title", e.target.value)}
                 placeholder="např. Kampaně Montelienu" /></label>
      )}

      {(draft.mode === "boj" || draft.mode === "iniciativa") && battleSelect}
      {(draft.mode === "boj" || draft.mode === "iniciativa") && optionChecks}
      {draft.mode === "mapa" && mapSelect}
      {draft.mode === "mapa" && mapaOpts}
      {camPj && (
        (screenQ.data?.camera_age ?? Infinity) < 5
          ? <div className="obc-camsig on">Kamera PJ: živě</div>
          : server!.mode === "mapa"
            ? <div className="obc-camsig off">Kamera PJ: žádný signál — <Link to={`/boj/mapa/${server!.map_id}/zakladni`}>otevři mapu {screenQ.data?.resolved?.name || server!.map_id}</Link> a obnov její stránku (F5)</div>
            : <div className="obc-camsig off">Kamera PJ: žádný signál — <Link to={`/boj?boj=${server!.battle_id}`}>otevři boj {screenQ.data?.resolved?.name || server!.battle_id}</Link> a obnov jeho stránku (F5)</div>
      )}

      {draft.mode === "obrazek" && (
        <>
          <label className="obc-field"><span>Cesta nebo URL obrázku</span>
            <input className="input" value={draft.image} placeholder="04_Postavy/obrazky/x.webp nebo https://…"
                   onChange={e => setDraftField("image", e.target.value)} /></label>
          {draft.image && <img className="obc-thumb" src={imgSrc(draft.image)} alt=""
                               onError={e => ((e.target as HTMLImageElement).style.display = "none")}
                               onLoad={e => ((e.target as HTMLImageElement).style.display = "")} />}
          <label className="obc-field"><span>Popisek</span>
            <input className="input" value={draft.title} onChange={e => setDraftField("title", e.target.value)} /></label>
          <label className="obc-check">
            <input type="checkbox" checked={draft.options.kenburns}
                   onChange={e => setDraftField("options", { ...draft.options, kenburns: e.target.checked })} />
            <span>Ken Burns</span>
          </label>
          <label className={`obc-drop${uploadBusy ? " busy" : ""}`}
                 onDragOver={e => e.preventDefault()}
                 onDrop={e => { e.preventDefault(); void onDropImage(e.dataTransfer.files?.[0]); }}>
            <Upload size={14} /> {uploadBusy ? "Nahrávám…" : "nebo přetáhni soubor sem"}
            <input type="file" accept="image/*" className="obc-file"
                   onChange={e => void onDropImage(e.target.files?.[0])} />
          </label>
        </>
      )}

      {draft.mode === "text" && (
        <>
          <label className="obc-field"><span>Nadpis</span>
            <input className="input" value={draft.title} onChange={e => setDraftField("title", e.target.value)} /></label>
          <label className="obc-field"><span>Text (Markdown)</span>
            <textarea className="input obr-textarea" rows={10} value={draft.text}
                      onChange={e => setDraftField("text", e.target.value)} /></label>
          {scrollCtl}
        </>
      )}

      {draft.mode === "stranka" && (
        <>
          <label className="obc-field"><span>Stránka</span>
            <input className="input" value={pageQ} placeholder="Hledej stránku…"
                   onChange={e => setPageQ(e.target.value)} /></label>
          {draft.page_path && <div className="obc-picked">Vybráno: <b>{draft.page_path}</b>
            <button className="btn btn-ghost !text-xs" onClick={() => setDraftField("page_path", "")}>zrušit</button></div>}
          <div className="obc-hits">
            {pageHits.map(h => (
              <button key={h.path} className="obc-hit" onClick={() => { setDraftField("page_path", h.path); setPageQ(""); }}>
                {h.title} <i>{h.path}</i>
              </button>
            ))}
          </div>
          {scrollCtl}
        </>
      )}

      <div className="obc-actions">
        <button className="btn btn-primary" onClick={() => void save(draft)}>
          <LayoutList size={14} /> Promítnout
        </button>
        <button className={`btn obr-curtain-btn${draft.curtain ? " on" : ""}`}
                onClick={() => { setDraft(d => ({ ...d, curtain: !d.curtain })); void applyPatch({ curtain: !draft.curtain }); }}
                title="Opona (B)">
          Opona {draft.curtain ? "ON" : "OFF"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="obc-page">
      <header className="obc-head">
        <h1>Obrazovka hráčů</h1>
        <MonitorPicker sid={sid} />
      </header>
      <ScreenTabs sid={sid} pick={setSid} />
      <div className="obc-cols">
        <div className="obc-preview" title="Živý náhled — přesně to, co vidí hráči">
          <iframe key={sid} src={`/obrazovka/${sid}?nahled=1`} title="Náhled obrazovky" />
        </div>
        <div className="obc-right">{editor}</div>
      </div>
    </div>
  );
}
