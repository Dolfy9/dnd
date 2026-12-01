import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronLeft, ChevronRight, ChevronDown, Star, StickyNote, UserPlus, X } from "lucide-react";
import { ApiError, get } from "../api";
import { canEditInView, useApp } from "../store";
import Markdown from "../components/Markdown";
import MulticlassKalkulacka from "../components/MulticlassKalkulacka";
import CatalogView from "../components/CatalogView";
import { catalogCategory } from "../components/catalogCategories";
import { catalogColumns, type CatalogValues } from "../components/catalogColumns";
import { catalogIcon } from "../components/catalogIcons";

type Sek = { id: string; nazev: string; en?: string; typ?: string; treti_strana?: boolean; trida?: string; index_knihy?: boolean };
type Kap = { id: string; nazev: string; en?: string; cislo?: number; priloha?: string; sekce: Sek[]; prehled?: Sek };
type Pol = {
  kind: string; key: string; name: string; podtitul: string; zdroj: string;
  treti_strana: boolean; vlastni: boolean; stranka?: string | null;
  meta: CatalogValues; nahledy?: string[]; url?: string | null;
};
type Ref = { kap: string; sek: string; nazev: string } | null;
type SekData = {
  kapitola: Omit<Kap, "sekce">; sekce: Sek & { zdroj?: string }; prev: Ref; next: Ref;
  html: string; toc: { id: string; title: string }[];
  polozky?: Pol[]; filtry?: { pole: string; nazev: string; hodnoty: string[] }[];
  skupiny?: { id: string; nazev: string; klice: string[] }[];
  akce?: { trida: string }; stranka_url?: string;
};
type Zalozka = { url: string; title: string; sub: string };
type Vysledky = { items: { url: string; nazev: string; kontext: string }[]; total: number };

const kapLabel = (k: { cislo?: number; priloha?: string }) =>
  k.cislo ? `Kapitola ${k.cislo}` : k.priloha ? `Příloha ${k.priloha}` : "";

function readHash(hash: string) {
  try { return decodeURIComponent(hash.slice(1)); } catch { return ""; }
}

function legacyLink(path: string, legacy: boolean) {
  if (!legacy) return path;
  const [url, anchor] = path.split("#");
  return `${url}${url.includes("?") ? "&" : "?"}legacy=true${anchor ? `#${anchor}` : ""}`;
}

const isTcoeSection = (path: string) => path.startsWith("/prirucka/tcoe/");

/* localStorage stav per uživatel (záložky, poznámky, jazyk) */
function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : init; } catch { return init; }
  });
  useEffect(() => {
    try { const s = localStorage.getItem(key); setV(s ? JSON.parse(s) : init); } catch { setV(init); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = (n: T) => { setV(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* plné úložiště */ } };
  return [v, save];
}

function usePrirucka() {
  const user = useApp((s) => s.user);
  const editor = useApp(canEditInView);
  const pre = `mont-prirucka-${user?.login || "anon"}`;
  const [zalozky, setZalozky] = useLocal<Zalozka[]>(`${pre}-zalozky`, []);
  const [poznamky, setPoznamky] = useLocal<Record<string, string>>(`${pre}-poznamky`, {});
  const [lang, setLang] = useLocal<"cs" | "en">("mont-prirucka-lang", "cs");
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const legacy = params.get("legacy") === "true";
  const setLegacy = (value: boolean) => {
    const next = new URLSearchParams(params);
    if (value) next.set("legacy", "true"); else next.delete("legacy");
    if (!value && isTcoeSection(pathname)) {
      navigate({ pathname: "/prirucka", search: next.toString() });
    } else {
      setParams(next);
    }
  };
  const toggleZalozka = (z: Zalozka) =>
    setZalozky(zalozky.some((x) => x.url === z.url) ? zalozky.filter((x) => x.url !== z.url) : [z, ...zalozky]);
  const setPoznamka = (url: string, t: string) => {
    const n = { ...poznamky };
    if (t.trim()) n[url] = t; else delete n[url];
    setPoznamky(n);
  };
  return { zalozky, toggleZalozka, poznamky, setPoznamka, lang, setLang, legacy, setLegacy, editor };
}

function prefillUrl(p: Pol): string | null {
  if (p.meta.legacy) return null;
  const q: Record<string, string> | null = p.kind === "species" ? { druh: p.name }
    : p.kind === "background" ? { pozadi: p.name }
    : p.kind === "subclass" ? { trida: String(p.meta.trida || ""), podtrida: p.name }
    : p.kind === "class" ? { trida: p.name } : null;
  return q ? "/postava/nova?" + new URLSearchParams(q).toString() : null;
}

function Badges({ p }: { p: { treti_strana?: boolean; vlastni?: boolean; zdroj?: string; meta?: CatalogValues } }) {
  return (
    <>
      {p.vlastni && <span className="chip chip-accent">vlastní</span>}
      {p.treti_strana && <span className="chip" title={p.zdroj}>3. strana</span>}
      {p.meta?.legacy === true && <span className="chip">Legacy</span>}
    </>
  );
}

// ---------- obsah (levý sloupec) ----------

function Hledani({ lang, legacy }: { lang: "cs" | "en"; legacy: boolean }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const q = text.trim();
  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="px-2 mb-3" role="search">
      <label htmlFor="pr-hledat" className="block mb-1">Hledat v příručce</label>
      <input className="input w-full !py-1" id="pr-hledat" type="search" maxLength={120} value={text}
        onChange={(e) => setText(e.target.value)} />
      {q.length >= 2 && q === query && (
        <HledaniVysledky key={`${lang}:${query}:${legacy}`} lang={lang} legacy={legacy} query={query}
          onSelect={() => { setText(""); setQuery(""); }} />
      )}
    </div>
  );
}

function HledaniVysledky({ lang, legacy, query, onSelect }: { lang: "cs" | "en"; legacy: boolean; query: string; onSelect: () => void }) {
  const [offset, setOffset] = useState(0);
  const vysledky = useQuery({
    queryKey: ["prirucka-hledat", query, offset, lang, ...(legacy ? [true] : [])],
    queryFn: () => get<Vysledky>(legacyLink(`/api/prirucka/hledat?${new URLSearchParams({ q: query, offset: String(offset), lang })}`, legacy)),
  });
  if (vysledky.isPending) return <p role="status">Hledám…</p>;
  if (vysledky.isError) return <p role="status">Vyhledávání se nezdařilo.</p>;
  if (!vysledky.data.items.length) return <p role="status">Nic nenalezeno.</p>;
  return (
    <>
      <ul className="mt-1">
        {vysledky.data.items.map((item) => <li key={item.url}>
          <Link className="block py-1" to={legacyLink(item.url, legacy)} onClick={onSelect}>
            {item.nazev}<small className="block text-[var(--ink-3)]">{item.kontext}</small>
          </Link>
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-1">
        {offset > 0 && <button className="btn sm" onClick={() => setOffset(offset - 25)}>Předchozí</button>}
        {offset + 25 < vysledky.data.total && <button className="btn sm" onClick={() => setOffset(offset + 25)}>Další</button>}
      </div>
    </>
  );
}

function Toc({ kapitoly, kap, sek, ctx }: { kapitoly: Kap[]; kap?: string; sek?: string; ctx: ReturnType<typeof usePrirucka> }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => { if (kap) setOpen((o) => ({ ...o, [kap]: true })); }, [kap]);
  const { legacy, setLegacy, zalozky, lang } = ctx;
  return (
    <nav className="pr-toc font-ui">
      <Link to={legacyLink("/prirucka", legacy)} className={"pr-toc-home" + (!kap ? " on" : "")}><BookOpen size={14} /> Příručka hráče</Link>
      <label className="flex items-center gap-2 px-2 mb-3">
        <input type="checkbox" checked={legacy} onChange={e => setLegacy(e.target.checked)} /> Zobrazit Legacy
      </label>
      <Hledani lang={lang} legacy={legacy} />
      {kapitoly.map((k) => (
        <div key={k.id}>
          <button className={"pr-toc-kap" + (k.id === kap ? " on" : "")} onClick={() => setOpen({ ...open, [k.id]: !open[k.id] })}>
            <ChevronRight size={12} className={open[k.id] ? "rotate-90" : ""} />
            <span>{kapLabel(k) && <small>{kapLabel(k)}</small>}{k.nazev}</span>
          </button>
          {open[k.id] && (k.prehled ? [k.prehled, ...k.sekce] : k.sekce).map((s) => (
            <Link key={s.id} to={legacyLink(`/prirucka/${k.id}/${s.id}`, legacy)}
              className={"pr-toc-sek" + (k.id === kap && s.id === sek ? " on" : "")}>{s.nazev}</Link>
          ))}
        </div>
      ))}
      {!!zalozky.length && (
        <div className="pr-toc-zal">
          <div className="pr-toc-h"><Star size={11} /> Záložky</div>
          {zalozky.map((z) => <Link key={z.url} to={z.url} className="pr-toc-sek" title={z.sub}>{z.title}</Link>)}
        </div>
      )}
    </nav>
  );
}

// ---------- položka seznamu (rozbalovací) ----------

function Polozka({ p, lang, open, onToggle, secUrl, ctx }: {
  p: Pol; lang: string; open: boolean; onToggle: () => void; secUrl: string; ctx: ReturnType<typeof usePrirucka>;
}) {
  const det = useQuery({
    queryKey: ["prirucka-pol", p.kind, p.key, lang, ctx.legacy],
    queryFn: () => get<{ html: string }>(legacyLink(`/api/prirucka/polozka/${p.kind}/${encodeURIComponent(p.key)}?lang=${lang}`, ctx.legacy)),
    enabled: open,
  });
  const url = legacyLink(`${secUrl}#i-${encodeURIComponent(p.key)}`, !!p.meta.legacy);
  const zal = ctx.zalozky.some((z) => z.url === url);
  const pre = ctx.editor ? prefillUrl(p) : null;
  return (
    <div id={`i-${p.key}`} className={"pr-item" + (open ? " open" : "")}>
      <button className="pr-item-h" onClick={onToggle}>
        <ChevronDown size={14} className={"shrink-0 transition-transform " + (open ? "" : "-rotate-90")} />
        <span className="pr-item-n">{p.name}</span>
        <span className="pr-item-s">{p.podtitul}</span>
        <Badges p={p} />
        {zal && <Star size={12} className="text-[var(--accent)] shrink-0" fill="currentColor" />}
      </button>
      {open && (
        <div className="pr-item-b">
          <div className="pr-item-act font-ui">
            <button className="btn sm" onClick={() => ctx.toggleZalozka({ url, title: p.name, sub: p.podtitul })}>
              <Star size={12} fill={zal ? "currentColor" : "none"} /> {zal ? "Odebrat záložku" : "Záložka"}
            </button>
            {pre && <Link className="btn sm" to={pre}><UserPlus size={12} /> Použít pro novou postavu</Link>}
            {p.stranka && <Link className="btn sm" to={`/p/${p.stranka.replace(/\.md$/, "")}`}>Stránka obsahu</Link>}
            {p.zdroj && <span className="text-[11px] text-[var(--ink-3)] ml-auto">{p.zdroj}</span>}
          </div>
          {det.isLoading ? <div className="text-sm text-[var(--ink-3)]">Načítám…</div>
            : det.error ? <div className="text-sm text-red-400">{det.error.message}</div>
            : <Markdown html={det.data?.html || ""} />}
        </div>
      )}
    </div>
  );
}

function Seznam({ d, lang, secUrl, ctx }: { d: SekData; lang: string; secUrl: string; ctx: ReturnType<typeof usePrirucka> }) {
  const loc = useLocation();
  const [q, setQ] = useState("");
  const [f, setF] = useState<Record<string, string>>({});
  const [bez3, setBez3] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => { setQ(""); setF({}); setOpen({}); }, [secUrl]);

  // #i-<klíč> → rozbalit a odrolovat (odkazy ze seznamů kouzel, záložky)
  useEffect(() => {
    if (!loc.hash.startsWith("#i-")) return;
    const key = readHash(loc.hash).slice(2);
    if (!key) return;
    setOpen((o) => ({ ...o, [key]: true }));
    setQ(""); setF({});
    const t = setTimeout(() => document.getElementById(`i-${key}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [loc.hash, d]);

  const anchors = d.skupiny;
  const active = anchors?.find((g) => g.id === readHash(loc.hash)) || anchors?.[0];
  const items = useMemo(() => {
    const keys = active && new Set(active.klice);
    return (d.polozky || []).filter((p) => !keys || keys.has(p.key));
  }, [d.polozky, active]);
  const targetKey = loc.hash.startsWith("#i-") ? readHash(loc.hash).slice(2) : "";
  const has3 = items.some((p) => p.treti_strana);
  const shown = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("cs");
    return items.filter((p) =>
      (!n || p.name.toLocaleLowerCase("cs").includes(n) || p.podtitul.toLocaleLowerCase("cs").includes(n))
      && (!bez3 || !p.treti_strana || p.key === targetKey)
      && Object.entries(f).every(([k, v]) => {
        if (!v) return true;
        const m = p.meta[k];
        return Array.isArray(m) ? m.includes(v) : m === v;
      }));
  }, [items, q, f, bez3, targetKey]);
  const kind = items[0]?.kind || "";
  const category = catalogCategory<Pol>(kind, p => p.meta, p => p.name);
  const columns = catalogColumns<Pol>(kind, "Název", p => p.name, p => p.meta);
  const toggle = (p: Pol) => {
    setOpen((prev) => ({ ...prev, [p.key]: !prev[p.key] }));
    if (!open[p.key]) requestAnimationFrame(() => document.getElementById(`i-${p.key}`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  return (
    <div className="pr-list">
      {active && <div className="mb-3">
        <nav className="seg flex-wrap font-ui" aria-label="Seznamy kouzel podle povolání">
          {anchors?.map((g) => <Link key={g.id} to={`${secUrl}#${g.id}`} className={g === active ? "on" : ""} aria-current={g === active}>{g.nazev}</Link>)}
        </nav>
        <h2 className="pr-h2 mt-4" id={active.id}>{active.nazev}</h2>
      </div>}
      <div className="pr-filters font-ui">
        <input className="input !w-56 !py-1 !text-sm" placeholder="Hledat…" value={q} onChange={(e) => setQ(e.target.value)} />
        {(d.filtry || []).filter(x => !category?.fields.includes(x.pole)).map((x) => (
          <select key={x.pole} className="input !w-auto !py-1 !text-sm" value={f[x.pole] || ""}
            onChange={(e) => setF({ ...f, [x.pole]: e.target.value })}>
            <option value="">{x.nazev}: vše</option>
            {x.hodnoty.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        ))}
        {has3 && (
          <label className="text-[12px] flex items-center gap-1">
            <input type="checkbox" checked={bez3} onChange={(e) => setBez3(e.target.checked)} /> skrýt 3. strany
          </label>
        )}
        <span className="text-[12px] text-[var(--ink-3)] ml-auto">{shown.length} / {items.length}</span>
        {Object.values(open).some(Boolean) && (
          <button className="btn sm" onClick={() => setOpen({})}><X size={12} /> Sbalit vše</button>
        )}
      </div>
      <CatalogView storageKey={secUrl} items={shown} columns={columns} category={category}
        showRegardless={p => p.key === targetKey} describe={(p) => ({
        id: p.key, title: p.name, kind: p.kind, images: p.nahledy,
        href: p.url || (active ? `/prirucka/kouzla/popisy#i-${encodeURIComponent(p.key)}` : undefined),
        open: () => toggle(p), expanded: !!open[p.key],
        icon: catalogIcon(p.kind, p.meta.skola || p.meta.typ || p.meta.kategorie),
        badge: <><Badges p={p} />{ctx.zalozky.some(z => z.url === legacyLink(`${secUrl}#i-${encodeURIComponent(p.key)}`, !!p.meta.legacy)) &&
          <Star size={12} className="text-[var(--accent)]" fill="currentColor" aria-label="V záložkách" />}</>,
      })} />
      {shown.filter(p => open[p.key]).map((p) => (
        <Polozka key={p.key} p={p} lang={lang} secUrl={secUrl} ctx={ctx}
          open onToggle={() => toggle(p)} />
      ))}
    </div>
  );
}

// ---------- sekce ----------

function Sekce({ kap, sek, ctx, tridy }: { kap: string; sek: string; ctx: ReturnType<typeof usePrirucka>; tridy: string[] }) {
  const loc = useLocation();
  const { lang, legacy } = ctx;
  const q = useQuery({
    queryKey: ["prirucka", kap, sek, lang, legacy],
    queryFn: () => get<SekData>(legacyLink(`/api/prirucka/${kap}/${sek}?lang=${lang}`, legacy)),
    placeholderData: (prev, query) => query?.queryKey[4] === legacy ? prev : undefined,
  });
  const secUrl = `/prirucka/${kap}/${sek}`;
  const [noteOpen, setNoteOpen] = useState(false);
  const note = ctx.poznamky[secUrl] || "";
  const [draft, setDraft] = useState(note);
  useEffect(() => { setDraft(ctx.poznamky[secUrl] || ""); setNoteOpen(!!ctx.poznamky[secUrl]); /* eslint-disable-next-line */ }, [secUrl]);
  useEffect(() => {
    if (draft === note) return;
    const t = setTimeout(() => ctx.setPoznamka(secUrl, draft), 500);
    return () => clearTimeout(t);
  }, [draft, note, secUrl, ctx]);

  // kotva nadpisu (#id) po načtení HTML
  useEffect(() => {
    if (!q.data || !loc.hash || loc.hash.startsWith("#i-") || loc.hash.startsWith("#srd-")) return;
    const t = setTimeout(() => document.getElementById(readHash(loc.hash))?.scrollIntoView({ block: "start" }), 60);
    return () => clearTimeout(t);
  }, [q.data, loc.hash]);

  if (q.isLoading) return <div className="p-8 font-ui text-[var(--ink-3)]">Načítám…</div>;
  if (q.error || !q.data) {
    const missing = !q.error || (q.error instanceof ApiError && q.error.status === 404);
    return <div className="p-8 font-ui">
      <h1 className="text-xl mb-2" role="alert">{missing ? "Kapitola nenalezena" : "Kapitolu se nepodařilo načíst"}</h1>
      <p className="mb-3">Vyber kapitolu v menu nebo použij hledání v příručce.</p>
      <Link className="btn" to={`/prirucka${loc.search}`}>Zpět na přehled příručky</Link>
      {!missing && <button className="btn ml-2" onClick={() => void q.refetch()}>Zkusit znovu</button>}
    </div>;
  }
  const d = q.data;
  const bookmark = legacyLink(secUrl, d.sekce.typ === "legacy");
  const zal = ctx.zalozky.some((z) => z.url === bookmark);
  const isList = !!d.polozky;

  return (
    <article className="pr-article fade-in">
      <div className="pr-crumb font-ui">
        {kapLabel(d.kapitola) && <b>{kapLabel(d.kapitola)}:</b>} {d.kapitola.nazev}
        {d.kapitola.en && <span> · {d.kapitola.en}</span>}
      </div>
      <div className="pr-head">
        <div>
          <h1>{d.sekce.nazev}</h1>
          {d.sekce.en && d.sekce.en !== d.sekce.nazev && <div className="pr-en">{d.sekce.en}</div>}
        </div>
        <div className="pr-head-act font-ui">
          <div className="seg">
            <button className={lang === "cs" ? "on" : ""} onClick={() => ctx.setLang("cs")}>CS</button>
            <button className={lang === "en" ? "on" : ""} onClick={() => ctx.setLang("en")}>EN</button>
          </div>
          <button className="btn sm" title={zal ? "Odebrat záložku" : "Přidat záložku"}
            onClick={() => ctx.toggleZalozka({ url: bookmark, title: d.sekce.nazev, sub: d.kapitola.nazev })}>
            <Star size={13} fill={zal ? "currentColor" : "none"} />
          </button>
          <button className={"btn sm" + (note ? " btn-primary" : "")} title="Poznámka" onClick={() => setNoteOpen(!noteOpen)}>
            <StickyNote size={13} />
          </button>
          {d.akce && ctx.editor && (
            <Link className="btn sm" to={`/postava/nova?${new URLSearchParams({ trida: d.akce.trida })}`}>
              <UserPlus size={13} /> Nová postava
            </Link>
          )}
        </div>
      </div>
      {(d.sekce.treti_strana || d.sekce.zdroj) && (
        <div className="font-ui text-[12px] text-[var(--ink-3)] mb-3 flex gap-2 items-center">
          <Badges p={d.sekce} /> {d.sekce.zdroj}
        </div>
      )}
      {noteOpen && (
        <textarea className="input pr-note" rows={4} placeholder="Tvoje poznámky k této sekci (ukládají se v tomto prohlížeči)…"
          value={draft} onChange={(e) => setDraft(e.target.value)} />
      )}
      {!d.skupiny && d.toc.length > 2 && (
        <div className="pr-subtoc font-ui">
          {d.toc.map((t) => <a key={t.id} href={`#${t.id}`} onClick={(e) => {
            e.preventDefault(); document.getElementById(t.id)?.scrollIntoView({ block: "start", behavior: "smooth" });
          }}>{t.title}</a>)}
        </div>
      )}
      {d.html && !d.skupiny && <Markdown html={d.html} />}
      {d.stranka_url && <p className="font-ui"><Link className="btn" to={d.stranka_url}>Otevřít stránku →</Link></p>}
      {d.sekce.typ === "kalkulacka" && <MulticlassKalkulacka tridy={tridy} />}
      {d.sekce.typ === "trida" && d.akce && (
        <details className="pr-calc" key={d.akce.trida}>
          <summary className="font-ui">Multiclass kalkulačka – {d.akce.trida} s dalšími povoláními a druhem</summary>
          <MulticlassKalkulacka tridy={tridy} vychozi={d.akce.trida} />
        </details>
      )}
      {isList && (
        <>
          {d.sekce.typ === "trida" && <h2 className="pr-h2" id="subclassy">Subclassy</h2>}
          <Seznam d={d} lang={lang} secUrl={secUrl} ctx={ctx} />
        </>
      )}
      <div className="pr-pager font-ui">
        {d.prev ? <Link to={legacyLink(`/prirucka/${d.prev.kap}/${d.prev.sek}`, legacy)} className="btn"><ChevronLeft size={14} /> {d.prev.nazev}</Link> : <span />}
        {d.next ? <Link to={legacyLink(`/prirucka/${d.next.kap}/${d.next.sek}`, legacy)} className="btn">{d.next.nazev} <ChevronRight size={14} /></Link> : <span />}
      </div>
    </article>
  );
}

// ---------- titulní strana ----------

function Titul({ kapitoly, ctx }: { kapitoly: Kap[]; ctx: ReturnType<typeof usePrirucka> }) {
  const notes = Object.entries(ctx.poznamky);
  return (
    <article className="pr-article fade-in">
      <h1 className="chapter-title">Příručka hráče</h1>
      <div className="chapter-rule"><i>✦</i></div>
      <p className="text-center text-[var(--ink-2)] italic mb-8">Pravidla D&D 2024 v pořadí Player's Handbook, sestavená z knihovny pravidel Montelienu.</p>
      <div className="pr-cover">
        {kapitoly.map((k) => (
          <div key={k.id} className="card p-4">
            <div className="font-ui text-[11px] uppercase tracking-wider text-[var(--ink-3)]">{kapLabel(k) || "\u00a0"}</div>
            <Link to={legacyLink(`/prirucka/${k.id}/${k.prehled?.id || k.sekce[0]?.id}`, ctx.legacy)} className="pr-cover-t">{k.nazev}</Link>
            {k.en && <div className="font-ui text-[12px] text-[var(--ink-3)] mb-2">{k.en}</div>}
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-ui text-[12px]">
              {k.sekce.slice(0, 14).map((s) => <Link key={s.id} to={legacyLink(`/prirucka/${k.id}/${s.id}`, ctx.legacy)}>{s.nazev}</Link>)}
            </div>
          </div>
        ))}
      </div>
      {(!!ctx.zalozky.length || !!notes.length) && (
        <div className="grid gap-3 sm:grid-cols-2 mt-6">
          <div className="card p-4 font-ui text-sm">
            <h3 className="font-bold mb-2 flex items-center gap-1"><Star size={14} /> Záložky</h3>
            {ctx.zalozky.length ? ctx.zalozky.map((z) => (
              <div key={z.url} className="flex items-center gap-2 py-0.5">
                <Link to={z.url} className="truncate">{z.title}</Link>
                <span className="text-[11px] text-[var(--ink-3)] truncate">{z.sub}</span>
                <button className="ml-auto text-[var(--ink-3)]" title="Odebrat" onClick={() => ctx.toggleZalozka(z)}><X size={12} /></button>
              </div>
            )) : <div className="text-[var(--ink-3)]">Žádné záložky.</div>}
          </div>
          <div className="card p-4 font-ui text-sm">
            <h3 className="font-bold mb-2 flex items-center gap-1"><StickyNote size={14} /> Poznámky</h3>
            {notes.length ? notes.map(([url, t]) => (
              <Link key={url} to={legacyLink(url, ctx.legacy || isTcoeSection(url))} className="block py-0.5 hover:no-underline">
                <span className="text-[11px] text-[var(--ink-3)]">{url.replace("/prirucka/", "")}</span>
                <div className="truncate text-[var(--ink-2)]">{t}</div>
              </Link>
            )) : <div className="text-[var(--ink-3)]">Žádné poznámky.</div>}
          </div>
        </div>
      )}
    </article>
  );
}

export function PriruckaRedirect() {
  const { "*": chapter = "" } = useParams();
  const { hash, search } = useLocation();
  const params = new URLSearchParams({ chapter: chapter.replace(/\/$/, ""), anchor: readHash(hash) });
  const redirect = useQuery({
    queryKey: ["prirucka-presmerovani", params.toString()],
    queryFn: () => get<{ url: string }>(`/api/prirucka/presmerovani?${params}`),
    enabled: !!chapter,
    retry: false,
  });
  if (chapter && redirect.isPending) return <div className="p-8 font-ui">Načítám příručku…</div>;
  const [pathname, target] = (redirect.data?.url || "/prirucka").split("#");
  return <Navigate replace to={{ pathname, search, hash: target ? `#${target}` : "" }} />;
}

export default function Prirucka() {
  const { kap, sek } = useParams();
  const ctx = usePrirucka();
  const [tocOpen, setTocOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setTocOpen(false), [loc.pathname]);
  const toc = useQuery({ queryKey: ["prirucka-toc", ctx.legacy],
    queryFn: () => get<{ kapitoly: Kap[] }>(legacyLink("/api/prirucka", ctx.legacy)) });
  const kapitoly = toc.data?.kapitoly || [];
  const tridy = useMemo(() => (kapitoly.find((k) => k.id === "povolani")?.sekce || [])
    .filter(s => !s.index_knihy).map(s => s.trida || s.nazev), [kapitoly]);

  return (
    <div className="pr-layout">
      <aside className={"pr-aside" + (tocOpen ? " open" : "")}>
        <button className="pr-aside-btn btn sm font-ui" onClick={() => setTocOpen(!tocOpen)}>
          <BookOpen size={13} /> Obsah příručky
        </button>
        <Toc kapitoly={kapitoly} kap={kap} sek={sek} ctx={ctx} />
      </aside>
      <div className="min-w-0">
        {toc.isLoading ? <div className="p-8 font-ui text-[var(--ink-3)]">Načítám příručku…</div>
          : kap && sek ? <Sekce kap={kap} sek={sek} ctx={ctx} tridy={tridy} />
          : <Titul kapitoly={kapitoly} ctx={ctx} />}
      </div>
    </div>
  );
}
