import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookA } from "lucide-react";
import { get } from "../api";
import { PageHeader } from "../components/ui";
import CatalogView, { type CatalogColumn } from "../components/CatalogView";
import { catalogIcon } from "../components/catalogIcons";
import Markdown from "../components/Markdown";

type Row = Record<string, unknown>;
type Col = CatalogColumn<Row>;

const d = (r: Row, k: string) => (r.data as Row | undefined)?.[k];

const KINDS: Record<string, { label: string; api: string; cols: Col[]; rule?: string }> = {
  postavy: {
    label: "Postavy", api: "/api/catalog/postavy",
    cols: [
      { label: "Jméno", value: (r) => r.name },
      { label: "Titul", value: (r) => r.titul },
      { label: "Druh", value: (r) => r.druh },
      { label: "Povolání", value: (r) => r.tridy },
      { label: "Úroveň", sort: "number", value: (r) => r.uroven },
      { label: "Vazeb", sort: "number", value: (r) => r["zmínky"] },
    ],
  },
  obchody: {
    label: "Obchody", api: "/api/catalog/obchody",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Typ", value: (r) => r.typ },
      { label: "Město", value: (r) => (r.mesto as Row)?.title || "" },
      { label: "Majitel", value: (r) => ((r.majitel as Row[]) || []).map((m) => m.name).join(", ") },
      { label: "Čtvrť", value: (r) => r.ctvrt },
    ],
  },
  druhy: {
    label: "Druhy", api: "/api/catalog/druhy",
    cols: [
      { label: "Druh", value: (r) => r.name },
      { label: "Velikost", value: (r) => r.velikost },
      { label: "Rychlost", sort: "number", value: (r) => r.rychlost },
      { label: "Zdroj", value: (r) => r.zdroj },
    ],
  },
  frakce: {
    label: "Frakce", api: "/api/catalog/entity/frakce",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Štítky", value: (r) => ((r.tags as string[]) || []).join(", ") },
    ],
  },
  mesta: {
    label: "Města", api: "/api/catalog/entity/mesto",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Štítky", value: (r) => ((r.tags as string[]) || []).join(", ") },
    ],
  },
  zeme: {
    label: "Země", api: "/api/catalog/entity/zeme",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Štítky", value: (r) => ((r.tags as string[]) || []).join(", ") },
    ],
  },
  povolani: {
    label: "Povolání (Classes)", api: "/api/rules/list/class", rule: "class",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Hit Die", sort: "number", value: (r) => d(r, "hit_die") || d(r, "hit-die") || d(r, "kostka") },
    ],
  },
  podtridy: {
    label: "Podtřídy", api: "/api/rules/list/subclass", rule: "subclass",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Třída", value: (r) => d(r, "class") || d(r, "trida") },
    ],
  },
  pozadi: {
    label: "Pozadí", api: "/api/rules/list/background", rule: "background",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Feat", value: (r) => d(r, "feat") || d(r, "origin_feat") },
    ],
  },
  featy: {
    label: "Featy", api: "/api/rules/list/feat", rule: "feat",
    cols: [
      { label: "Název", value: (r) => r.name },
      { label: "Kategorie", value: (r) => d(r, "kategorie") || d(r, "category") },
    ],
  },
  kouzla: {
    label: "Kouzla", api: "/api/rules/list/spell", rule: "spell",
    cols: [
      { label: "Kouzlo", value: (r) => r.name },
      { label: "Úroveň", sort: "level", value: (r) => d(r, "uroven") },
      { label: "Škola", value: (r) => d(r, "skola") },
      { label: "Sesílání", value: (r) => d(r, "cas") },
      { label: "Dosah", sort: "distance", value: (r) => d(r, "dosah") },
    ],
  },
  bestiar: {
    label: "Bestiář", api: "/api/rules/list/monster", rule: "monster",
    cols: [
      { label: "Netvor", value: (r) => r.name },
      { label: "CR", sort: "number", value: (r) => d(r, "cr") },
      { label: "HP", sort: "number", value: (r) => d(r, "hp") },
      { label: "AC", sort: "number", value: (r) => d(r, "ac") },
    ],
  },
  predmety: {
    label: "Předměty", api: "/api/rules/list/item", rule: "item",
    cols: [
      { label: "Předmět", value: (r) => r.name },
      { label: "Typ", value: (r) => d(r, "druh") || d(r, "kategorie") },
      { label: "Vzácnost", value: (r) => d(r, "vzacnost") },
      { label: "Cena", sort: "cost", value: (r) => d(r, "cena") },
    ],
  },
  glosar: {
    label: "Glosář", api: "/api/rules/list/glossary", rule: "glossary",
    cols: [
      { label: "Pojem", value: (r) => r.name },
      { label: "Štítek", value: (r) => d(r, "stitek") },
    ],
  },
};

function RuleDetail({ rule, row, close }: { rule: string; row: Row; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const query = useQuery({
    queryKey: ["catalog-detail", rule, row.key],
    queryFn: () => get<{ html: string }>(`/api/rules/${rule}/${encodeURIComponent(String(row.key))}?html=true`),
  });
  return <dialog className="catalog-detail card" ref={dialog} onClose={close} aria-labelledby="catalog-detail-title">
    <header className="catalog-toolbar justify-between">
      <h2 id="catalog-detail-title" className="font-head text-xl">{String(row.name)}</h2>
      <button type="button" className="btn" onClick={() => dialog.current?.close()}>Zavřít</button>
    </header>
    {query.error ? <p role="alert">{query.error.message}</p>
      : query.isLoading ? <p role="status">Načítám…</p>
      : query.data?.html ? <Markdown html={query.data.html} /> : <p>Podrobnosti nejsou k dispozici.</p>}
  </dialog>;
}

export default function Catalog() {
  const { kind = "postavy" } = useParams();
  return <CatalogPage key={kind} kind={kind} />;
}

function CatalogPage({ kind }: { kind: string }) {
  const def = Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : undefined;
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [selected, setSelected] = useState<Row>();
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput), 250);
    return () => clearTimeout(t);
  }, [qInput]);
  const data = useQuery({
    queryKey: ["catalog", kind, q],
    queryFn: () => get<{ items: Row[]; total: number }>(
      `${def!.api}?q=${encodeURIComponent(q)}${def!.rule ? "&katalog=true" : ""}`),
    enabled: !!def,
    placeholderData: (prev) => prev,
  });
  if (!def) return <div className="p-8 font-ui text-[var(--ink-3)]">Neznámý katalog „{kind}“.</div>;
  return (
    <div className="p-6 max-w-6xl mx-auto fade-in">
      <PageHeader icon={<BookA size={20} />} title={def.label}
        subtitle={`${data.data?.total ?? 0} položek`}
        actions={<input className="input !w-64 !py-1.5 !text-sm"
          aria-label="Filtrovat katalog" placeholder="Filtrovat katalog…" value={qInput}
          onChange={(e) => setQInput(e.target.value)} />} />
      <div className="seg mb-4 flex-wrap">
        {Object.entries(KINDS).map(([k, v]) => (
          <Link key={k} to={`/katalog/${k}`} className={k === kind ? "on" : ""}>{v.label}</Link>
        ))}
      </div>
      <CatalogView storageKey={`katalog:${kind}`} items={data.data?.items || []} columns={def.cols}
        loading={data.isLoading} error={data.error?.message} describe={row => ({
          id: String(row.id ?? row.key), title: String(row.name),
          href: typeof row.url === "string" ? row.url : undefined,
          open: def.rule ? () => setSelected(row) : undefined,
          images: (row.nahledy || row.obrazky) as string[] | undefined ||
            (row.portret ? [`/repo${encodeURI(String(row.portret))}`] : undefined),
          icon: catalogIcon(def.rule || kind, d(row, "skola") || d(row, "typ") || d(row, "kategorie") || row.typ),
        })} />
      {selected && def.rule && <RuleDetail key={String(selected.key)} rule={def.rule} row={selected} close={() => setSelected(undefined)} />}
    </div>
  );
}
