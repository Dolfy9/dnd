import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookOpen, Search } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { get } from "../api";
import Markdown from "../components/Markdown";
import {
  BOOK, CHAPTERS, KINDS, asRecord, backgroundFeat, buildHandbook, chapterHref, classSpellId,
  entryHref, entryId, searchHandbook, spellClasses, translated, valueText,
  type Catalogues, type Entry, type Rule, type RuleData, type SearchPage, type Section,
} from "./handbookModel";
import "./priruckaHrace.css";

const proseTitles: Record<string, string> = {
  "Rhythm of Play": "Průběh hry", "The Six Abilities": "Šest atributů", "D20 Tests": "D20 Tests",
  Proficiency: "Proficiency", Actions: "Akce", "Social Interaction": "Společenské interakce",
  Exploration: "Průzkum", Combat: "Boj", "Damage and Healing": "Zranění a léčení",
  "Choose a Character Sheet": "Výběr deníku postavy", "Create Your Character": "Tvorba postavy krok za krokem",
  "Level Advancement": "Postup po úrovních", "Starting at Higher Levels": "Začátek na vyšší úrovni",
  Multiclassing: "Multiclassing", Trinkets: "Drobnosti",
};

type ProseHeading = { id: string; title: string; text: string; children: ProseHeading[] };

function proseHeadings(html: string): ProseHeading[] {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const sections: ProseHeading[] = [];
  let parent: ProseHeading | undefined;
  let current: ProseHeading | undefined;
  for (const el of Array.from(body.children)) {
    if (el.matches("h2[id], h3[id]")) {
      const heading = el.textContent?.replace(/¶$/, "").trim() || el.id;
      current = { id: el.id, title: proseTitles[heading] || heading, text: heading, children: [] };
      if (el.tagName === "H2" || !parent) {
        parent = current;
        sections.push(current);
      } else parent.children.push(current);
    } else if (current) current.text += " " + (el.textContent || "");
  }
  return sections;
}

const fieldLabels: Record<string, string> = {
  uroven: "Úroveň", skola: "Škola", tridy: "Povolání", cas: "Doba sesílání", dosah: "Dosah",
  slozky: "Složky", trvani: "Trvání", atributy: "Atributy", dovednosti: "Dovednosti",
  nastroj: "Nástroj", vybava: "Výbava", feat: "Origin feat", velikost: "Velikost", rychlost: "Rychlost",
  delka_zivota: "Délka života", typ: "Typ", kategorie: "Kategorie", predpoklad: "Předpoklady",
  cena: "Cena (GP)", vaha: "Hmotnost (lb)", cr: "CR", ac: "AC", hp: "HP", xp: "XP",
  jazyky: "Jazyky", smysly: "Smysly", pasivni_vnimani: "Passive Perception",
  zarovnani: "Přesvědčení", zachrany: "Záchranné hody",
  imunity: "Immunity", odolnosti: "Resistance", iniciativa: "Initiative",
};

function RuleFields({ pairs }: { pairs: [string, string][] }) {
  const fields = pairs.filter(([, value]) => value !== "");
  return fields.length > 0 && <dl className="phb-fields">
    {fields.map(([key, value]) => <div key={key}><dt>{fieldLabels[key] || key}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function RuleFeatures({ title, value, dictionary }: { title: string; value: unknown; dictionary: Record<string, string> }) {
  const features = Array.isArray(value)
    ? value.map(asRecord).map((feature) => [valueText(feature.nazev), feature] as const)
    : Object.entries(asRecord(value));
  return features.length > 0 && <div className="phb-features">
    <h4>{title}</h4>
    {features.map(([name, feature]) => {
      const fields = asRecord(feature);
      const text = valueText(fields.text ?? feature);
      return <div key={name}>
        <strong>{name}</strong>{fields.uroven != null && <span className="chip ml-2">Úroveň {valueText(fields.uroven)}</span>}
        {text && <p>{translated(text, dictionary)}</p>}
      </div>;
    })}
  </div>;
}

function LevelTable({ value }: { value: unknown }) {
  const levels = Object.entries(asRecord(value)).map(([level, data]) => [level, asRecord(data)] as const);
  const columns = Array.from(new Set(levels.flatMap(([, data]) => Object.keys(data))));
  return columns.length > 0 && <div className="phb-table" tabIndex={0} aria-label="Tabulka postupu po úrovních">
    <table>
      <thead><tr><th scope="col">Úroveň</th>{columns.map((col) => <th scope="col" key={col}>{col}</th>)}</tr></thead>
      <tbody>{levels.map(([level, data]) => <tr key={level}>
        <th scope="row">{level}</th>{columns.map((col) => <td key={col}>{valueText(data[col]) || "—"}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function RuleDetail({ entry, book, dictionary }: {
  entry: Entry; book: ReturnType<typeof buildHandbook>; dictionary: Record<string, string>;
}) {
  const { data, kind, name } = entry;
  const hitDice = kind === "monster" ? valueText(data.hp_vzorec).trim() : "";
  const pairs = (kind === "class" ? Object.entries(asRecord(data.core))
    : Object.keys(fieldLabels).filter((key) => key in data).map((key) => [key, data[key]]))
    .map(([key, value]): [string, string] => {
      const field = valueText(value);
      return [String(key), key === "hp" && field && hitDice ? `${field} (${hitDice})` : field];
    });
  const parent = kind === "subclass" ? book.classes.find((c) => c.key === data.trida) : undefined;
  const feat = kind === "background" ? backgroundFeat(entry, book.feats) : undefined;
  const hasSpells = kind === "class" && book.spells.some((spell) => spellClasses(spell).includes(name));
  const text = valueText(data.cs || data.text);
  return <div className="phb-detail">
    <div className="phb-detail-title">
      {kind !== "class" && <h3>{name}</h3>}
      {data.zdroj ? <span className="chip">{valueText(data.zdroj)}</span> : null}
    </div>
    <RuleFields pairs={pairs} />
    {(feat || parent || hasSpells) && <div className="phb-related">
      {feat && <Link to={entryHref(feat)}>Origin feat: {feat.name} <ArrowRight size={14} /></Link>}
      {parent && <Link to={entryHref(parent)}>Povolání: {parent.name} <ArrowRight size={14} /></Link>}
      {hasSpells && <Link to={chapterHref("kouzla", classSpellId(name))}>Seznam kouzel: {name} <ArrowRight size={14} /></Link>}
    </div>}
    {text && <p className="phb-description">{translated(text, dictionary)}</p>}
    <LevelTable value={data.tabulka} />
    {(["rysy", "akce", "bonusove_akce", "reakce"] as const).map((key, i) =>
      <RuleFeatures key={key} title={["Rysy", "Akce", "Bonusové akce", "Reakce"][i]} value={data[key]} dictionary={dictionary} />)}
  </div>;
}

function ChapterSection({ section, active, book, dictionary, depth = 0 }: {
  section: Section; active: string; book: ReturnType<typeof buildHandbook>; dictionary: Record<string, string>; depth?: number;
}) {
  const Heading = depth === 0 ? "h2" : "h3";
  const classEntry = section.entries?.find((entry) => entry.kind === "class");
  return <section id={section.id} className="phb-section">
    <Heading>{classEntry ? <Link to={entryHref(classEntry)}>{section.title}</Link> : section.title}</Heading>
    {section.links && <ul className="phb-entry-list">
      {section.links.map((entry) => <li key={entryId(entry)}>
        <Link to={entryHref(entry)}>{entry.name}</Link>
        {entry.kind === "spell" && <span>{Number(entry.data.uroven) === 0 ? "Cantrip" : "Úroveň " + valueText(entry.data.uroven)}</span>}
      </li>)}
    </ul>}
    {classEntry && active === entryId(classEntry) && <RuleDetail entry={classEntry} book={book} dictionary={dictionary} />}
    {!classEntry && section.entries && <ul className="phb-entry-list">
      {section.entries.map((entry) => {
        const id = entryId(entry);
        return <li key={id} id={id} className={active === id ? "phb-selected" : undefined}>
          {active === id
            ? <RuleDetail entry={entry} book={book} dictionary={dictionary} />
            : <Link to={entryHref(entry)}>{entry.name}</Link>}
        </li>;
      })}
    </ul>}
    {section.children?.map((child) => <ChapterSection key={child.id} section={child} active={active}
      book={book} dictionary={dictionary} depth={depth + 1} />)}
  </section>;
}

type TocNode = { id: string; title: string; children?: TocNode[] };

function TocLinks({ nodes, chapter, active }: { nodes: TocNode[]; chapter: string; active: string }) {
  return <ul className="phb-toc-tree">
    {nodes.map(({ id, title, children }) => <li key={id}>
      <Link to={chapterHref(chapter, id)} aria-current={active === id ? "location" : undefined}>{title}</Link>
      {!!children?.length && <TocLinks nodes={children} chapter={chapter} active={active} />}
    </li>)}
  </ul>;
}

function searchPages(book: ReturnType<typeof buildHandbook>, prose: Record<string, ProseHeading[]>, dictionary: Record<string, string>) {
  const pages: SearchPage[] = [];
  function searchable(value: unknown): string {
    if (typeof value === "string") return value + " " + translated(value, dictionary);
    if (Array.isArray(value)) return value.map(searchable).join(" ");
    if (typeof value === "number") return String(value);
    return Object.entries(asRecord(value)).map(([name, field]) => name + " " + searchable(field)).join(" ");
  }
  for (const chapter of CHAPTERS) {
    pages.push({ href: chapterHref(chapter.id), title: chapter.title, context: "Příručka hráče", text: chapter.subtitle });
    const append = (id: string, title: string, text = "") => pages.push({
      href: chapterHref(chapter.id, id), title, context: chapter.title, text,
    });
    function addProse(headings: ProseHeading[]) {
      for (const heading of headings) {
        append(heading.id, heading.title, heading.text);
        addProse(heading.children);
      }
    }
    function addSections(sections: Section[]) {
      for (const section of sections) {
        if (section.entries?.every((entry) => entry.kind !== "class") ?? true) append(section.id, section.title);
        for (const entry of section.entries || []) append(entryId(entry), entry.name, searchable(entry.data));
        addSections(section.children || []);
      }
    }
    addProse(prose[chapter.id] || []);
    addSections(book.sections[chapter.id] || []);
  }
  return pages;
}

function hashId(hash: string) {
  try { return decodeURIComponent(hash.slice(1)); } catch { return ""; }
}

const emptyDictionary: Record<string, string> = {};

export default function PriruckaHrace() {
  const { chapter: chapterId } = useParams();
  const { hash, key } = useLocation();
  const active = hashId(hash);
  const index = CHAPTERS.findIndex((chapter) => chapter.id === chapterId);
  const chapter = CHAPTERS[index];
  const [query, setQuery] = useState("");
  const [searchLimit, setSearchLimit] = useState(25);
  const prose = useQuery({
    queryKey: ["phb-prose"], staleTime: 300_000,
    queryFn: () => get<{ chapters: Record<string, string>; translations: Record<string, string> }>("/api/rules/handbook/chapters"),
  });
  const catalogueQueries = useQueries({
    queries: KINDS.map((kind) => ({
      queryKey: ["phb-catalogue", kind], staleTime: 300_000,
      queryFn: () => get<{ items: Rule[] }>(`/api/rules/list/${kind}?zdroj=oficialni`),
    })),
    combine: (results) => ({
      data: Object.fromEntries(results.map((result, i) => [KINDS[i], result.data?.items])) as Catalogues,
      pending: results.some((result) => result.isPending),
      error: results.some((result) => result.isError),
    }),
  });
  const book = useMemo(() => buildHandbook(catalogueQueries.data), [catalogueQueries.data]);
  const dictionary = prose.data?.translations || emptyDictionary;
  const headings = useMemo(() => Object.fromEntries(CHAPTERS.flatMap((item) =>
    "prose" in item && prose.data?.chapters[item.prose] ? [[item.id, proseHeadings(prose.data.chapters[item.prose])]] : [],
  )) as Record<string, ProseHeading[]>, [prose.data]);
  const pages = useMemo(() => searchPages(book, headings, dictionary), [book, headings, dictionary]);
  const results = useMemo(() => searchHandbook(pages, query), [pages, query]);
  const sections = book.sections[chapter?.id] || [];
  const loading = prose.isPending || catalogueQueries.pending;
  const error = prose.isError || catalogueQueries.error;
  const html = chapter && "prose" in chapter ? prose.data?.chapters[chapter.prose] : undefined;
  const toc = (chapter && headings[chapter.id]) || sections;

  useEffect(() => {
    setQuery("");
    setSearchLimit(25);
  }, [key]);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => document.getElementById(active)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [active, key, html, book]);

  return <div className="phb fade-in">
    <header className="phb-header">
      <Link to={BOOK} className="phb-brand"><BookOpen size={25} aria-hidden="true" /><div>
        <span>D&amp;D 2024 · Montelien</span><strong>Příručka hráče</strong>
      </div></Link>
      <form className="phb-search" role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="phb-search">Hledat v příručce</label>
        <div><Search size={16} aria-hidden="true" /><input className="input" id="phb-search" type="search"
          placeholder="Např. Fireball nebo léčení" value={query}
          onChange={(event) => { setQuery(event.target.value); setSearchLimit(25); }} /></div>
      </form>
    </header>
    <div className="phb-layout">
      <nav className="phb-toc card" aria-label="Obsah příručky">
        <div className="phb-eyebrow">Obsah příručky</div>
        <Link to={BOOK} aria-current={!chapterId ? "page" : undefined}>Přehled</Link>
        <ol>
          {CHAPTERS.map((item) => <li key={item.id}>
            {item.label === "A" && <div className="phb-eyebrow phb-appendix-label">Dodatky</div>}
            <Link to={chapterHref(item.id)} aria-current={chapterId === item.id ? "page" : undefined}>
              <span>{item.label}</span>{item.title}
            </Link>
            {chapterId === item.id && !!toc.length && <TocLinks nodes={toc} chapter={item.id} active={active} />}
          </li>)}
        </ol>
      </nav>
      <article className="phb-paper card">
        {loading && <p role="status" className="phb-notice">Načítám obsah příručky…</p>}
        {error && <p role="alert" className="phb-notice">Některé zdroje se nepodařilo načíst. Zkus obnovit stránku.</p>}
        {query.trim() ? <>
          <div className="phb-eyebrow">Vyhledávání v celé příručce</div>
          <h1>Výsledky hledání</h1>
          <p className="phb-intro" aria-live="polite">{results.length ? `Nalezeno: ${results.length}` : !loading && "Nic nenalezeno."}</p>
          <ul className="phb-results">
            {results.slice(0, searchLimit).map((result) => <li key={result.href}>
              <Link to={result.href}><strong>{result.title}</strong><small>{result.context}</small></Link>
            </li>)}
          </ul>
          {results.length > searchLimit && <button className="btn" onClick={() => setSearchLimit(searchLimit + 25)}>Zobrazit další</button>}
        </> : chapter ? <>
          <div className="phb-eyebrow">{index < 7 ? "Kapitola" : "Dodatek"} {chapter.label}</div>
          <h1>{chapter.title}</h1>
          <p className="phb-intro">{chapter.subtitle}</p>
          {html && <>
            <p className="phb-notice">Text kapitoly vychází ze SRD a je v repozitáři v angličtině.</p>
            <Markdown html={html.replace(/^\s*<h1\b[^>]*>[\s\S]*?<\/h1>/i, "")} />
          </>}
          {chapter.id === "multiverzum" && <p className="phb-notice">Přehled multiverza a rovin existence v repozitáři není. Tento dodatek čeká na zdrojový text.</p>}
          {chapter.id === "tvorove" && <p className="phb-notice">Jde o výběr tvorů z místního SRD, nikoli úplný dodatek PHB. <Link to="/katalog/bestiar">Otevřít bestiář</Link>.</p>}
          {chapter.id === "vybaveni" && <p className="phb-notice">Katalog běžného vybavení ze SRD. Souvislý text kapitoly (např. pravidla cen a výroby) v repozitáři není.</p>}
          {chapter.id === "kouzla" && <p className="phb-notice">Souvislá pravidla sesílání v repozitáři nejsou. Najdeš tu dostupná hesla ze SRD a katalog kouzel označených jako PHB.</p>}
          {sections.map((section) => <ChapterSection key={section.id} section={section} active={active} book={book} dictionary={dictionary} />)}
          <nav className="phb-pagination" aria-label="Sousední kapitoly">
            {index > 0 && <Link to={chapterHref(CHAPTERS[index - 1].id)}><ArrowLeft size={15} /> {CHAPTERS[index - 1].title}</Link>}
            {index < CHAPTERS.length - 1 && <Link to={chapterHref(CHAPTERS[index + 1].id)}>{CHAPTERS[index + 1].title} <ArrowRight size={15} /></Link>}
          </nav>
        </> : chapterId ? <>
          <h1>Kapitola nenalezena</h1><Link to={BOOK}>Zpět na přehled příručky</Link>
        </> : <>
          <div className="phb-eyebrow">Pravidla pro hráče · 2024</div>
          <h1>Příručka hráče</h1>
          <p className="phb-intro">Od prvního hodu až po kouzla. Příručka řadí pravidla a katalogy Montelienu podle kapitol Player’s Handbook 2024.</p>
          <div className="phb-overview">
            {CHAPTERS.map((item) => <Link key={item.id} to={chapterHref(item.id)} className="card">
              <span>{item.label}</span><div><strong>{item.title}</strong><small>{item.subtitle}</small></div><ArrowRight size={15} />
            </Link>)}
          </div>
          <p className="phb-notice">Příručka používá pouze místní data, nejde o úplný přepis knihy. Kde český překlad chybí, zůstává původní text.</p>
        </>}
        <footer className="phb-source">
          Obsah ze <a href="https://www.dndbeyond.com/srd">System Reference Document 5.2.1</a> od Wizards of the Coast LLC,
          upravený pro Montelien, je dostupný pod licencí <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
        </footer>
      </article>
    </div>
  </div>;
}
