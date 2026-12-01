import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookA } from "lucide-react";
import { get } from "../api";
import { PageHeader } from "../components/ui";
import CatalogView from "../components/CatalogView";
import { catalogCategory } from "../components/catalogCategories";
import { catalogColumns, itemPriceNote, itemPriceText, type CatalogValues } from "../components/catalogColumns";
import { catalogIcon } from "../components/catalogIcons";
import Markdown from "../components/Markdown";
import NewEntityDialog from "../components/NewEntityDialog";
import { isEditor, useApp } from "../store";
import itemSchema from "../../../schemas/predmet.json";

type Row = CatalogValues;
const ruleData = (r: Row) => (r.data || {}) as Row;
const isLegacy = (r: Row) => ruleData(r).legacy === true || r.legacy === true;
const displayName = (r: Row) => String(r.alias || r.name);
const sourceName = (r: Row) => typeof r.alias === "string" ? `SRD: ${r.name}` : undefined;
const BOOK_NOTICE = "Plný text v knize";
const itemFields = itemSchema.sections.flatMap(section => section.fields);

function itemOption(field: "typ" | "vzacnost", value: unknown) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  const key = field === "typ" && text === "wondrous item" ? "wondrous" : text;
  return itemFields.find(f => f.key === field)?.options?.find(option => option.toLowerCase() === key) ?? "";
}

const KINDS: Record<string, { label: string; api: string; nameLabel: string; rule?: string }> = {
  postavy: { label: "Postavy", api: "/api/catalog/postavy", nameLabel: "Jméno" },
  obchody: { label: "Obchody", api: "/api/catalog/obchody", nameLabel: "Název" },
  druhy: { label: "Druhy", api: "/api/catalog/druhy", nameLabel: "Druh" },
  frakce: { label: "Frakce", api: "/api/catalog/entity/frakce", nameLabel: "Název" },
  mesta: { label: "Města", api: "/api/catalog/entity/mesto", nameLabel: "Název" },
  zeme: { label: "Země", api: "/api/catalog/entity/zeme", nameLabel: "Název" },
  povolani: { label: "Povolání (Classes)", api: "/api/rules/list/class", nameLabel: "Název", rule: "class" },
  podtridy: { label: "Podtřídy", api: "/api/rules/list/subclass", nameLabel: "Název", rule: "subclass" },
  pozadi: { label: "Pozadí", api: "/api/rules/list/background", nameLabel: "Název", rule: "background" },
  featy: { label: "Featy", api: "/api/rules/list/feat", nameLabel: "Název", rule: "feat" },
  kouzla: { label: "Kouzla", api: "/api/rules/list/spell", nameLabel: "Kouzlo", rule: "spell" },
  bestiar: { label: "Bestiář", api: "/api/rules/list/monster", nameLabel: "Netvor", rule: "monster" },
  predmety: { label: "Předměty", api: "/api/rules/list/item", nameLabel: "Předmět", rule: "item" },
  glosar: { label: "Glosář", api: "/api/rules/list/glossary", nameLabel: "Pojem", rule: "glossary" },
};

function RuleDetail({ rule, row, close, prefill }: { rule: string; row: Row; close: () => void; prefill?: () => void }) {
  const [copyStatus, setCopyStatus] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const facts = ruleData(row);
  const indexCard = facts.index_knihy === true;
  const query = useQuery({
    queryKey: ["catalog-detail", rule, row.key],
    queryFn: () => get<{ html: string }>(`/api/rules/${rule}/${encodeURIComponent(String(row.key))}?html=true${isLegacy(row) ? "&legacy=true" : ""}`),
    enabled: !indexCard,
  });
  const fields = rule === "monster"
    ? [["Typ", facts.typ], ["Velikost", facts.velikost], ["CR", facts.cr]]
    : [["Kategorie", facts.kategorie], ["Vzácnost", facts.vzacnost], ["Attunement", facts.attunement ? "Ano" : "Ne"],
      ["Cena", itemPriceNote(facts) ? `${itemPriceText(facts)} (${itemPriceNote(facts)})` : itemPriceText(facts)]];
  return <dialog className="catalog-detail card" ref={dialog} onClose={close} aria-labelledby="catalog-detail-title">
    <header className="catalog-toolbar justify-between">
      <h2 id="catalog-detail-title" className="font-head text-xl">{displayName(row)}</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={async () => {
          const url = new URL(window.location.href);
          url.searchParams.delete("q");
          url.hash = encodeURIComponent(String(row.key));
          try {
            await navigator.clipboard.writeText(url.href);
            setCopyStatus("Odkaz zkopírován.");
          } catch { setCopyStatus("Odkaz se nepodařilo zkopírovat. Zkopíruj adresu z prohlížeče."); }
        }}>Kopírovat odkaz</button>
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>Zavřít</button>
      </div>
    </header>
    {copyStatus && <p role="status">{copyStatus}</p>}
    {isLegacy(row) && <p className="chip">Starší vydání · před pravidly 2024</p>}
    {sourceName(row) && <p className="text-sm text-[var(--ink-2)]">{sourceName(row)}</p>}
    {indexCard ? <div className="space-y-3">
      <p>{BOOK_NOTICE}: <strong>{String(facts.zdroj)}</strong>{typeof facts.strana === "number" && `, str. ${facts.strana}`}.</p>
      {typeof facts.shrnuti === "string" && <p>{facts.shrnuti}</p>}
      <dl>{fields.map(([label, value]) => <div className="flex gap-2" key={String(label)}>
        <dt className="font-semibold">{String(label)}:</dt><dd>{String(value || "—")}</dd>
      </div>)}</dl>
      <div className="catalog-toolbar">
        <a className="btn" href={String(facts.url)} target="_blank" rel="noreferrer">Otevřít na D&D Beyond</a>
        {prefill && <button type="button" className="btn" onClick={prefill}>Vytvořit vlastní předmět</button>}
      </div>
    </div> : query.error ? <p role="alert">{query.error.message}</p>
      : query.isLoading ? <p role="status">Načítám…</p>
      : query.data?.html ? <Markdown html={query.data.html} /> : <p>Podrobnosti nejsou k dispozici.</p>}
  </dialog>;
}

export default function Catalog() {
  const { kind = "postavy" } = useParams();
  return <CatalogPage key={kind} kind={kind} />;
}

function CatalogPage({ kind }: { kind: string }) {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const openedHash = useRef("");
  const def = Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : undefined;
  const legacy = new URLSearchParams(search).get("legacy") === "true";
  const canShowLegacy = !!def?.rule || kind === "druhy";
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [selected, setSelected] = useState<Row>();
  const [draft, setDraft] = useState<Row>();
  const editor = useApp(s => isEditor(s.user) && !s.previewPlayer);
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput), 250);
    return () => clearTimeout(t);
  }, [qInput]);
  const data = useQuery({
    queryKey: ["catalog", kind, q, ...(legacy ? [true] : [])],
    queryFn: () => get<{ items: Row[]; total: number }>(
      `${def!.api}?q=${encodeURIComponent(q)}${def!.rule ? "&katalog=true" : ""}${canShowLegacy && legacy ? "&legacy=true" : ""}`),
    enabled: !!def,
    placeholderData: (prev) => prev,
  });
  const linked = canShowLegacy && hash ? data.data?.items.find(row => (legacy || !isLegacy(row)) &&
    `#${encodeURIComponent(String(row.key))}` === hash) : undefined;
  useEffect(() => {
    if (!hash) {
      if (openedHash.current) setSelected(undefined);
      openedHash.current = "";
    }
    else if (linked && openedHash.current !== hash) {
      openedHash.current = hash;
      setSelected(linked);
    }
  }, [hash, linked]);
  const closeDetail = () => {
    setSelected(undefined);
    if (hash && openedHash.current === hash) navigate({ pathname, search, hash: "" }, { replace: true });
  };
  const shown = useMemo(() => {
    const items = (data.data?.items ?? []).filter(row => legacy || !isLegacy(row));
    const needle = qInput.trim().toLocaleLowerCase("cs");
    if (def?.rule !== "item" || !needle || (q === qInput && !data.isPlaceholderData)) return items;
    return items.filter(row => [row.name, row.alias, row.alias_cs].some(value =>
      typeof value === "string" && value.toLocaleLowerCase("cs").includes(needle)));
  }, [data.data?.items, data.isPlaceholderData, def, legacy, q, qInput]);
  if (!def) return <div className="p-8 font-ui text-[var(--ink-3)]">Neznámý katalog „{kind}“.</div>;
  const dataOf = def.rule ? ruleData : (row: Row) => row.data ? ruleData(row) : row;
  const detailRule = def.rule || (kind === "druhy" ? "species" : "");
  const columns = catalogColumns(def.rule || kind, def.nameLabel, displayName, dataOf);
  return (
    <div className="p-6 max-w-6xl mx-auto fade-in">
      <PageHeader icon={<BookA size={20} />} title={def.label}
        subtitle={`${data.data?.total ?? 0} položek`}
        actions={<><input className="input !w-64 !py-1.5 !text-sm"
          aria-label="Filtrovat katalog" placeholder="Filtrovat katalog…" value={qInput}
          onChange={(e) => setQInput(e.target.value)} />
          {canShowLegacy && <button type="button" className="btn sm" aria-pressed={legacy} onClick={() => {
              const params = new URLSearchParams(search);
              if (!legacy) params.set("legacy", "true"); else {
                params.delete("legacy");
                if (selected && isLegacy(selected)) setSelected(undefined);
              }
              navigate({ pathname, search: params.toString(), hash: legacy && selected && isLegacy(selected) ? "" : hash });
            }}>Zahrnout starší vydání (Legacy)</button>}</>} />
      {legacy && <p className="mb-3 text-sm text-[var(--ink-2)]">Starší záznamy jsou jen pro srovnání, v průvodci postavou se nenabízejí.</p>}
      <div className="seg mb-4 flex-wrap">
        {Object.entries(KINDS).map(([k, v]) => (
          <Link key={k} to={`/katalog/${k}${legacy && (v.rule || k === "druhy") ? "?legacy=true" : ""}`} className={k === kind ? "on" : ""}>{v.label}</Link>
        ))}
      </div>
      <CatalogView storageKey={`katalog:${kind}`} items={shown} columns={columns}
        searchText={qInput.trim()} resetSearch={() => { setQInput(""); setQ(""); }}
        category={catalogCategory(def.rule || kind, dataOf, row => String(row.name))}
        loading={data.isLoading} error={data.error?.message} describe={row => ({
          id: String(row.id ?? row.key), title: displayName(row), subtitle: sourceName(row), kind: def.rule || kind,
          href: typeof row.url === "string" ? row.url : undefined,
          open: def.rule || (detailRule && row.key) ? () => {
            setSelected(row);
            if (row.key) {
              const nextHash = `#${encodeURIComponent(String(row.key))}`;
              openedHash.current = nextHash;
              if (hash !== nextHash) navigate({ pathname, search, hash: nextHash }, { preventScrollReset: true });
            }
          } : undefined,
          badge: isLegacy(row) ? <span className="chip">Před 2024 · Legacy</span> : undefined,
          images: (row.nahledy || row.obrazky) as string[] | undefined ||
            (row.portret ? [`/repo${encodeURI(String(row.portret))}`] : undefined),
          icon: catalogIcon(def.rule || kind, ruleData(row).skola || ruleData(row).typ || ruleData(row).kategorie || row.typ),
        })} />
      {selected && detailRule && (legacy || !isLegacy(selected)) && <RuleDetail key={String(selected.key)} rule={detailRule} row={selected}
        close={closeDetail}
        prefill={editor && def.rule === "item" ? () => { setDraft(selected); closeDetail(); } : undefined} />}
      {draft && <NewEntityDialog initialType="predmet" initialName={String(draft.name)}
        initialData={{
          typ: itemOption("typ", ruleData(draft).kategorie), vzacnost: itemOption("vzacnost", ruleData(draft).vzacnost),
          naladeni: ruleData(draft).attunement, text: "",
        }} onClose={() => setDraft(undefined)} />}
    </div>
  );
}
