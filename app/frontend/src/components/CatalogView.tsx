import { useId, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, BookOpen, ChevronLeft, ChevronRight, Tag, type LucideIcon } from "lucide-react";
import type { CatalogCategory } from "./catalogCategories";
import CatalogPictogram, { type CardMark } from "./CatalogPictogram";
import ImageArrows from "./ImageArrows";
import "./catalogView.css";

export type CatalogColumn<T> = {
  label: string;
  value: (item: T) => unknown;
  sort?: "number" | "level" | "cost" | "distance";
  sortValue?: (item: T) => unknown;
  badge?: boolean;
  cardIcon?: LucideIcon;
  cardMark?: CardMark;
  cardText?: (text: string, row: T) => string | undefined;
  tooltip?: (row: T) => string | undefined;
};
export type CatalogEntry = {
  id: string;
  title: string;
  subtitle?: string;
  kind?: string;
  href?: string;
  open?: () => void;
  expanded?: boolean;
  images?: string[];
  icon?: ReactNode;
  badge?: ReactNode;
};
const collator = new Intl.Collator("cs", { numeric: true, sensitivity: "base" });
const asText = (value: unknown): string => {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([key, v]) => `${key}: ${asText(v)}`).join(", ");
  if (typeof value === "boolean") return value ? "Ano" : "Ne";
  return String(value);
};
const coin = { cp: .01, sp: .1, ep: .5, gp: 1, pp: 10 };
const feet = { ft: 1, foot: 1, feet: 1, yd: 3, yard: 3, yards: 3, mi: 5280, mile: 5280, miles: 5280 };

function magnitude(text: string, sort: CatalogColumn<unknown>["sort"]): number | undefined {
  if (sort === "level" && /^cantrip$/i.test(text)) return 0;
  if (sort === "distance") {
    if (/^self\b/i.test(text)) return 0;
    if (/^touch\b/i.test(text)) return .5;
    if (/^sight\b/i.test(text)) return Number.MAX_SAFE_INTEGER - 1;
    if (/^unlimited\b/i.test(text)) return Number.MAX_SAFE_INTEGER;
  }
  const match = text.match(/^(?:Level\s+)?([+-]?\d+(?:[.,]\d+)?)(?:\s*\/\s*(\d+))?(?:\s+(.*))?$/i);
  if (!match) return undefined;
  const [, number, denominator, unit] = match;
  const unitKey = unit?.toLowerCase().replace(/\.$/, "");
  const factor = sort === "cost" && unitKey ? coin[unitKey as keyof typeof coin]
    : sort === "distance" && unitKey ? feet[unitKey as keyof typeof feet] : 1;
  const result = Number(number.replace(",", ".")) / (denominator ? Number(denominator) : 1) * factor;
  return Number.isFinite(result) ? result : undefined;
}

export function sortCatalog<T>(items: T[], column: CatalogColumn<T>, descending: boolean): T[] {
  return items.map(item => {
    const text = asText((column.sortValue || column.value)(item)).trim();
    return { item, text, number: column.sort ? magnitude(text, column.sort) : undefined };
  }).sort((a, b) => {
    if (!a.text || !b.text) return Number(!a.text) - Number(!b.text);
    if (column.sort === "distance" && (a.number === undefined) !== (b.number === undefined))
      return Number(a.number === undefined) - Number(b.number === undefined);
    const order = a.number !== undefined && b.number !== undefined ? a.number - b.number
      : (Number(a.number === undefined) - Number(b.number === undefined)) || collator.compare(a.text, b.text);
    return descending ? -order : order;
  }).map(({ item }) => item);
}

function EntryControl({ entry, children, className, labelId, descriptionId }: {
  entry: CatalogEntry; children: ReactNode; className?: string; labelId?: string; descriptionId?: string;
}) {
  const accessibility = { "aria-labelledby": labelId, "aria-describedby": descriptionId };
  return entry.href ? <Link className={className} {...accessibility} to={entry.href}>{children}</Link>
    : entry.open ? <button type="button" className={className} {...accessibility} aria-expanded={entry.expanded} onClick={entry.open}>{children}</button>
      : <span className={className}>{children}</span>;
}

function Card<T>({ row, entry, columns }: { row: T; entry: CatalogEntry; columns: CatalogColumn<T>[] }) {
  const titleId = useId();
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);
  const count = entry.images?.length || 0;
  const current = index % (count || 1);
  const image = entry.images?.[current];
  const hasImage = !!image && !failed.includes(image);
  const stats = columns.flatMap(({ value, label, badge, cardIcon: Icon = Tag, cardMark, cardText, tooltip }) => {
    if (!badge) return [];
    const text = asText(value(row)).trim();
    return text && text !== "—" ? [{ label, text, Icon, cardMark, cardText, note: tooltip?.(row) }] : [];
  });
  const marks = stats.flatMap(({ cardMark, label, text }) => cardMark
    ? [<span className="catalog-token" key={label} title={`${label}: ${text}`}>
      <CatalogPictogram mark={cardMark} value={text} />
      <small aria-hidden="true">{cardMark === "gem" ? text : label}</small>
    </span>] : []);
  const facts = stats.flatMap(({ label, text, cardText, note }) => {
    const compact = !/^neověřeno$/i.test(text) && cardText?.(text, row);
    return compact ? [<span key={label} title={`${label}: ${text}${note ? ` (${note})` : ""}`}>{compact}</span>] : [];
  });
  const description = stats.map(({ label, text, note }) => `${label}: ${text}${note ? ` (${note})` : ""}`).join("; ");
  const statsId = description ? `${titleId}-stats` : undefined;
  const step = (delta: number) => setIndex(index => (index + count + delta) % count);
  return <article data-kind={entry.kind} className={`catalog-card card kampan-card${hasImage ? "" : " catalog-card-compact"}`}
    onKeyDown={count > 1 ? e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      step(e.key === "ArrowLeft" ? -1 : 1);
    } : undefined}>
    {hasImage && <img className="cover" src={image} alt="" loading="lazy" decoding="async"
      onError={() => setFailed(list => [...list, image])} />}
    <span className="kampan-card-grad" aria-hidden="true" />
    <span className="catalog-card-frame" aria-hidden="true">
      <i /><i /><i /><i />
    </span>
    <EntryControl entry={entry} className="catalog-card-open" labelId={titleId} descriptionId={statsId}>
      {!hasImage && <span aria-hidden="true" className="catalog-placeholder">{entry.icon || <BookOpen />}</span>}
      <span className="catalog-card-body">
        {(stats.length > 0 || entry.badge) && <span className="catalog-card-reveal">
          <span className="catalog-card-reveal-title" aria-hidden="true">{entry.title}</span>
          {stats.map(({ label, text, Icon }) => <span className="chip" key={label}>
            <b>{label}</b> {text}<Icon size={12} aria-hidden="true" />
          </span>)}
          {entry.badge}
        </span>}
        <strong id={titleId} title={entry.title}>{entry.title}</strong>
        {entry.subtitle && <span className="catalog-card-subtitle">{entry.subtitle}</span>}
        <span className="catalog-card-marks">{marks}{facts.length > 0 && <span className="catalog-card-facts">{facts}</span>}</span>
      </span>
    </EntryControl>
    {statsId && <span id={statsId} hidden>{description}</span>}
    {count > 1 && <ImageArrows name={entry.title} step={step} />}
  </article>;
}

type CollectionProps<T> = {
  storageKey: string; items: T[]; columns: CatalogColumn<T>[]; describe: (item: T) => CatalogEntry;
  pageSize?: number; loading?: boolean; error?: string;
  category?: CatalogCategory<T>;
  showRegardless?: (item: T) => boolean;
  searchText?: string;
  resetSearch?: () => void;
};

export default function CatalogView<T>(props: CollectionProps<T>) {
  return <Collection key={props.storageKey} {...props} />;
}

function Collection<T>({ storageKey, items, columns, describe, pageSize = 50, loading, error, category, showRegardless, searchText, resetSearch }: CollectionProps<T>) {
  const navigate = useNavigate();
  const key = storageKey === "katalog:druhy" ? "druhy-view" : `catalog-view:${storageKey}`;
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(key) === "table" ? "table" : "cards"; }
    catch { return "cards"; }
  });
  const [sort, setSort] = useState({ index: 0, descending: false });
  const categoryKey = `catalog-category:${storageKey}`;
  const [selected, setSelected] = useState(() => {
    try { return (localStorage.getItem(categoryKey) || "").trim(); }
    catch { return ""; }
  });
  const scopeKey = `${categoryKey}:scope`;
  const [scope, setScope] = useState(() => {
    try {
      const value = localStorage.getItem(scopeKey);
      return value === "magic" || value === "mundane" ? value : "";
    } catch { return ""; }
  });
  const [rarity, setRarity] = useState("");
  const activeFilters = [scope === "magic" ? "Magické předměty" : scope === "mundane" ? "Běžná výbava" : "", selected, rarity].filter(Boolean);
  const categoryId = (label: string) => label.trim().toLowerCase();
  const selectedId = categoryId(selected);
  const [pagination, setPagination] = useState({ items, page: 1 });
  const groups = new Map<string, { label: string; count: number }>();
  const rarities = new Map<string, { label: string; count: number }>();
  let magic = 0;
  const countGroup = (groups: Map<string, { label: string; count: number }>, label: string) => {
    const id = categoryId(label);
    const group = groups.get(id);
    if (group) {
      group.count++;
      if (label < group.label) group.label = label;
    } else groups.set(id, { label, count: 1 });
    return id;
  };
  const filtered = category ? items.filter(item => {
    const info = category.item?.(item);
    if (info?.magic) magic++;
    const forced = showRegardless?.(item);
    if (info && scope && info.magic !== (scope === "magic")) return forced;
    const id = countGroup(groups, info && scope === "magic" ? info.family : category.value(item).trim());
    const rarityId = info && scope === "magic" ? countGroup(rarities, info.rarity) : "";
    return ((!selectedId || id === selectedId) && (!rarity || rarityId === rarity)) || forced;
  }) : items;
  if (category && selectedId && !groups.has(selectedId)) groups.set(selectedId, { label: selected, count: 0 });
  const order = category?.order?.map(categoryId) ?? [];
  const rank = (id: string) => {
    const index = order.indexOf(id);
    return index < 0 ? order.length : index;
  };
  const categories = [...groups].sort(([a, left], [b, right]) =>
    rank(a) - rank(b) || collator.compare(left.label, right.label));
  if (rarity && !rarities.has(rarity)) rarities.set(rarity, { label: rarity, count: 0 });
  const rarityGroups = [...rarities].sort(([, a], [, b]) => collator.compare(a.label, b.label));
  const index = sort.index < columns.length ? sort.index : 0;
  const ordered = sortCatalog(filtered, columns[index], sort.descending);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = pagination.items === items ? Math.min(pages, pagination.page) : 1;
  const rows = ordered.slice((page - 1) * pageSize, page * pageSize);
  const selectPage = (next: number) => setPagination({ items, page: next });
  const selectCategory = (value: string) => {
    setSelected(value);
    selectPage(1);
    try { localStorage.setItem(categoryKey, value); } catch { /* soukromé prohlížení */ }
  };
  const selectSort = (next: number, descending = next === index && !sort.descending) => {
    setSort({ index: next, descending });
    selectPage(1);
  };
  const selectView = (mode: "cards" | "table") => {
    setView(mode);
    try { localStorage.setItem(key, mode); } catch { /* soukromé prohlížení */ }
  };
  return <section className="catalog-view font-ui">
    {category?.item && <div className="catalog-categories" role="group" aria-label="Druh výbavy">
      {([["", "Všechny předměty", items.length], ["mundane", "Běžná výbava", items.length - magic],
        ["magic", "Magické předměty", magic]] as const).map(([value, label, count]) =>
        <button type="button" key={value} aria-pressed={scope === value} onClick={() => {
          if (scope === value) return;
          setScope(value);
          setRarity("");
          selectCategory("");
          try { localStorage.setItem(scopeKey, value); } catch { /* soukromé prohlížení */ }
        }}>{label} <span>{count}</span></button>)}
    </div>}
    {category && (categories.length > 1 || selected) && <div className="catalog-categories" role="group" aria-label={category.label}>
      <button type="button" aria-pressed={!selected} onClick={() => selectCategory("")}>Vše <span>{category.item && scope ? scope === "magic" ? magic : items.length - magic : items.length}</span></button>
      {categories.map(([id, { label, count }]) => <button type="button" key={id} aria-pressed={selectedId === id} onClick={() => selectCategory(label)}>
        {label} <span>{count}</span>
      </button>)}
    </div>}
    {category?.item && scope === "magic" && rarityGroups.length > 0 && <div className="catalog-categories catalog-rarities" role="group" aria-label="Vzácnost">
      <button type="button" aria-pressed={!rarity} onClick={() => { setRarity(""); selectPage(1); }}>Všechny vzácnosti</button>
      {rarityGroups.map(([id, { label, count }]) => <button type="button" key={id} aria-pressed={rarity === id}
        onClick={() => { setRarity(id); selectPage(1); }}>
        <CatalogPictogram mark="gem" value={label} />{label} <span>{count}</span>
      </button>)}
    </div>}
    <div className="catalog-toolbar">
      <div className="seg" role="group" aria-label="Zobrazení katalogu">
        <button type="button" className={view === "cards" ? "on" : ""} aria-pressed={view === "cards"} onClick={() => selectView("cards")}>Karty</button>
        <button type="button" className={view === "table" ? "on" : ""} aria-pressed={view === "table"} onClick={() => selectView("table")}>Tabulka</button>
      </div>
      {view === "cards" && <>
        <label>Řadit podle <select className="input !w-auto" value={index} onChange={e => selectSort(Number(e.target.value), false)}>
          {columns.map((column, i) => <option value={i} key={column.label}>{column.label}</option>)}
        </select></label>
        <button type="button" className="btn" onClick={() => selectSort(index)}>{sort.descending ? "Sestupně ↓" : "Vzestupně ↑"}</button>
      </>}
    </div>
    {error ? <p className="p-4 text-red-400" role="alert">{error}</p>
      : loading ? <p className="p-4" role="status">Načítám…</p>
      : !rows.length ? <div className="p-4 text-[var(--ink-3)]">
        <p role="status">{searchText ? `Nic nenalezeno pro „${searchText}“.` : "Nic nenalezeno."}{activeFilters.length > 0 && ` Filtry: ${activeFilters.join(", ")}.`}</p>
        {searchText && resetSearch && <button className="btn mt-2 mr-2" onClick={resetSearch}>Vymazat dotaz</button>}
        {(selected || scope || rarity) && <button className="btn mt-2" onClick={() => {
          selectCategory(""); setScope(""); setRarity(""); resetSearch?.();
          try { localStorage.removeItem(scopeKey); } catch { /* soukromé prohlížení */ }
        }}>Zrušit všechny filtry</button>}
      </div>
      : view === "cards" ? <div className="catalog-grid">
        {rows.map(row => { const entry = describe(row); return <Card key={entry.id} row={row} entry={entry} columns={columns} />; })}
      </div> : <div className="card catalog-table-scroll" role="region" aria-label="Tabulka katalogu" tabIndex={0}>
        <table className="catalog-table">
          <thead><tr>{columns.map(({ label }, i) => {
            const Indicator = index !== i ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
            return <th key={label} scope="col" aria-sort={index !== i ? "none" : sort.descending ? "descending" : "ascending"}>
              <button type="button" onClick={() => selectSort(i)}>{label}<Indicator aria-hidden="true" size={13} /></button>
            </th>;
          })}</tr></thead>
          <tbody>{rows.map(row => {
            const entry = describe(row);
            return <tr key={entry.id} className={entry.href || entry.open ? "catalog-clickable" : undefined} onClick={e => {
              if ((e.target as HTMLElement).closest("a, button")) return;
              if (entry.href) navigate(entry.href);
              else entry.open?.();
            }}>
              {columns.map(({ label, value, tooltip }, i) => <td key={label}>{i === 0
                ? <EntryControl entry={entry} className="catalog-entry-name">{entry.title}{entry.badge}</EntryControl>
                : <span className="catalog-cell" title={tooltip?.(row)}>{asText(value(row)) || "—"}</span>}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>}
    {pages > 1 && <div className="catalog-pager">
      <button type="button" className="btn" aria-label="Předchozí strana" disabled={page <= 1} onClick={() => selectPage(page - 1)}><ChevronLeft size={14} /></button>
      <span>{page} / {pages}</span>
      <button type="button" className="btn" aria-label="Další strana" disabled={page >= pages} onClick={() => selectPage(page + 1)}><ChevronRight size={14} /></button>
    </div>}
  </section>;
}
