import { useEffect, useMemo, useState } from "react";
import Markdown from "./Markdown";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, X, AlertTriangle } from "lucide-react";
import { get, post } from "../api";

const AB = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
type Row = { trida: string; uroven: number; podtrida?: string };
type Vysledek = {
  chyby?: string[];
  uroven: number; pb: number; hp: number; kostky: Record<string, number>; ac: number; iniciativa: number;
  rychlost: number; rychlosti: Record<string, number>; zachrany_zdatnost: string[]; zachrany: Record<string, number>;
  trenink: { armor?: string; weapons?: string }; utoky_za_akci: number;
  overview: { velikost?: string; smysly?: string[]; species_typ?: string };
  kouzelnicka_uroven: number | null; sloty: number[]; pact: { pocet: number; uroven: number } | null;
  kouzla: Kouzla[];
  kouzleni: { trida: string; atribut: string; dc: number; atk: number; cantrips: number; pripravena: number; vzdy_pripravena: string[] }[];
  zdroje: { nazev: string; max: number; obnova: string }[]; res: { nazev: string; hodnota: string }[];
  features: { zdroj: string; uroven: number; nazev: string }[]; species_rysy: string[];
  prerekvizity: { trida: string; atributy: string[]; rezim: "all" | "any"; splneno: boolean | null }[];
  zdatnosti: { trida: string; typ: string; polozky: string[] }[]; poznamky: string[];
  chybejici_volby: { zdroj: string; volba: string }[];
};
type Rule = { key: string; name: string; data: Record<string, any> };
type Sp = { key: string; name: string };
type Kouzla = {
  trida: string; podtrida: string; typ: "spellcasting" | "pact" | "third"; seznam: string; uroven_tridy: number;
  atribut: string; dc: number; atk: number; cantrips: number; pripravena: number; max_uroven: number;
  arcanum: number[]; arcanum_vyber: Record<string, Sp[]>;
  vzdy: { uroven: number | null; zdroj: string; kouzla: string[] }[]; vyber: Record<string, Sp[]>;
};
const lvName = (l: string | number) => (String(l) === "0" ? "Cantrips" : `Level ${l}`);

function SpellDetail({ sp, onClose }: { sp: Sp; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["prirucka-pol", "spell", sp.key, "cs"],
    queryFn: () => get<{ html: string }>(`/api/prirucka/polozka/spell/${encodeURIComponent(sp.key)}?lang=cs`),
  });
  return (
    <div className="mk-spell">
      <div className="flex items-center gap-2"><b className="text-base">{sp.name}</b>
        <a className="text-[12px]" href={`/prirucka/kouzla/popisy#i-${encodeURIComponent(sp.key)}`} target="_blank" rel="noreferrer">v příručce ↗</a>
        <button className="btn sm ml-auto" onClick={onClose}><X size={12} /></button></div>
      {q.isLoading ? <div className="text-[var(--ink-3)]">Načítám…</div> : <Markdown html={q.data?.html || ""} />}
    </div>
  );
}

function KouzlaTridy({ k }: { k: Kouzla }) {
  const [open, setOpen] = useState<string | null>(null);
  const [sp, setSp] = useState<Sp | null>(null);
  const typ = k.typ === "pact" ? "Pact Magic" : k.typ === "third" ? `Spellcasting (${k.podtrida}, seznam ${k.seznam})` : "Spellcasting";
  const lists: [string, string, Sp[]][] = [
    ...Object.entries(k.vyber).filter(([, v]) => v.length).map(([l, v]) => [l, lvName(l), v] as [string, string, Sp[]]),
    ...Object.entries(k.arcanum_vyber).map(([l, v]) => [`a${l}`, `Mystic Arcanum ${l}`, v] as [string, string, Sp[]]),
  ];
  return (
    <div className="mk-kz">
      <div className="mk-kz-h"><b>{k.trida} {k.uroven_tridy}</b> <span>{typ} · {k.atribut} · DC {k.dc} · útok {sg(k.atk)}</span></div>
      <div className="mk-kz-n">
        <div><small>Cantrips</small><b>{k.cantrips}</b></div>
        <div><small>Připravená kouzla</small><b>{k.pripravena}</b></div>
        <div><small>Úrovně k přípravě</small><b>{k.max_uroven ? (k.max_uroven === 1 ? "1" : `1–${k.max_uroven}`) : "—"}</b></div>
        {k.typ === "pact" && <div><small>Mystic Arcanum</small><b>{k.arcanum.length ? k.arcanum.map((a) => `${a}.`).join(", ") : "—"}</b></div>}
      </div>
      <p className="text-[12px] text-[var(--ink-3)]">
        {k.pripravena ? <>Vybíráš {k.pripravena} kouzel úrovně {k.max_uroven === 1 ? "1" : `1–${k.max_uroven}`} ze seznamu {k.seznam} v libovolném poměru{k.typ === "pact" ? "; Pact sloty jsou vždy nejvyšší dostupné úrovně" : ""}.</> : null}
        {" "}Vždy připravená kouzla se do počtu nepočítají.
        {k.arcanum.length ? " Každé Mystic Arcanum je jedno kouzlo dané úrovně, sesílané 1× za Long Rest bez slotu." : ""}
      </p>
      {!!k.vzdy.length && (
        <div className="mb-2"><small className="mk-lbl">Vždy připravená</small>
          {k.vzdy.map((v, i) => (
            <div key={i} className="text-[13px]">{v.uroven != null && <b>od úrovně {v.uroven}: </b>}{v.kouzla.join(", ")} <small className="text-[var(--ink-3)]">({v.zdroj})</small></div>
          ))}
        </div>
      )}
      <small className="mk-lbl">Z čeho vybírat (klik = popis kouzla)</small>
      <div className="seg flex-wrap mb-1">
        {lists.map(([id, label, v]) => (
          <button key={id} className={open === id ? "on" : ""} onClick={() => setOpen(open === id ? null : id)}>{label} ({v.length})</button>
        ))}
      </div>
      {open && (
        <div className="mk-splist">
          {(lists.find(([id]) => id === open)?.[2] || []).map((x) => (
            <button key={x.key} className={"mk-sp" + (sp?.key === x.key ? " on" : "")} onClick={() => setSp(sp?.key === x.key ? null : x)}>{x.name}</button>
          ))}
        </div>
      )}
      {sp && <SpellDetail sp={sp} onClose={() => setSp(null)} />}
    </div>
  );
}

const sg = (n: number) => (n >= 0 ? "+" : "") + n;

export default function MulticlassKalkulacka({ tridy, vychozi }: { tridy: string[]; vychozi?: string }) {
  const [druh, setDruh] = useState("");
  const [rows, setRows] = useState<Row[]>([{ trida: vychozi || "", uroven: 3 }]);
  const [atr, setAtr] = useState<Record<string, number>>(Object.fromEntries(AB.map((a) => [a, 10])));
  const [res, setRes] = useState<Vysledek | null>(null);
  const [busy, setBusy] = useState(false);

  const druhy = useQuery({
    queryKey: ["prirucka", "puvod", "druhy", "cs"],
    queryFn: () => get<{ polozky: { key: string; name: string; treti_strana: boolean }[] }>("/api/prirucka/puvod/druhy?lang=cs"),
    staleTime: 600_000,
  });
  const sub = useQuery({
    queryKey: ["rules-subclass-all"],
    queryFn: () => get<{ items: Rule[] }>("/api/rules/list/subclass?size=0"),
    staleTime: 600_000,
  });
  const subBy = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const s of sub.data?.items || []) {
      if (s.data?.legacy) continue;
      (m[s.data?.trida] ||= []).push(s.name);
    }
    return m;
  }, [sub.data]);

  const celkem = rows.reduce((s, r) => s + (Number(r.uroven) || 0), 0);
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!rows.some((r) => r.trida)) { setRes(null); return; }
      setBusy(true);
      try { setRes(await post<Vysledek>("/api/prirucka/kalkulacka", { druh, tridy: rows, atributy: atr })); }
      catch (e: any) { setRes({ chyby: [e.message] } as Vysledek); }
      finally { setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [druh, rows, atr]);

  const setRow = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const pouzite = new Set(rows.map((r) => r.trida));

  return (
    <div className="mk font-ui">
      <div className="mk-form">
        <label className="mk-f"><span>Druh (Species)</span>
          <select className="input !py-1 !text-sm" value={druh} onChange={(e) => setDruh(e.target.value)}>
            <option value="">— bez druhu —</option>
            {(druhy.data?.polozky || []).map((d) => <option key={d.key} value={d.name}>{d.name}{d.treti_strana ? " (3. strana)" : ""}</option>)}
          </select>
        </label>
        <div className="mk-f"><span>Povolání a úrovně <b className={celkem > 20 ? "text-red-500" : ""}>({celkem}/20)</b></span>
          {rows.map((r, i) => (
            <div key={i} className="mk-row">
              <select className="input !py-1 !text-sm" value={r.trida} onChange={(e) => setRow(i, { trida: e.target.value, podtrida: "" })}>
                <option value="">— povolání —</option>
                {tridy.filter((t) => t === r.trida || !pouzite.has(t)).map((t) => <option key={t}>{t}</option>)}
              </select>
              <input type="number" min={1} max={20} className="input !py-1 !text-sm !w-16" value={r.uroven}
                onChange={(e) => setRow(i, { uroven: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
              {r.uroven >= 3 && !!subBy[r.trida]?.length ? (
                <select className="input !py-1 !text-sm" value={r.podtrida || ""} onChange={(e) => setRow(i, { podtrida: e.target.value })}>
                  <option value="">— subclass —</option>
                  {subBy[r.trida].map((s) => <option key={s}>{s}</option>)}
                </select>
              ) : <span />}
              {i === 0 && <span className="chip" title="Z prvního povolání máš záchrany a plné zdatnosti">výchozí</span>}
              {rows.length > 1 && <button className="btn sm" title="Odebrat" onClick={() => setRows(rows.filter((_, j) => j !== i))}><X size={12} /></button>}
            </div>
          ))}
          {rows.length < tridy.length && (
            <button className="btn sm self-start" onClick={() => setRows([...rows, { trida: "", uroven: 1 }])}><Plus size={12} /> Přidat povolání</button>
          )}
        </div>
        <div className="mk-f"><span>Atributy (pro předpoklady, HP a DC)</span>
          <div className="mk-abil">
            {AB.map((a) => (
              <label key={a}><small>{a}</small>
                <input type="number" min={1} max={30} className="input !py-1 !text-sm" value={atr[a]}
                  onChange={(e) => setAtr({ ...atr, [a]: Math.max(1, Math.min(30, Number(e.target.value) || 10)) })} />
              </label>
            ))}
          </div>
        </div>
      </div>

      {busy && !res && <div className="text-sm text-[var(--ink-3)]">Počítám…</div>}
      {res?.chyby?.length ? (
        <div className="mk-err">{res.chyby.map((c) => <div key={c}><AlertTriangle size={13} /> {c}</div>)}</div>
      ) : res && (
        <div className={"mk-out" + (busy ? " opacity-60" : "")}>
          <div className="mk-stats">
            {[["Úroveň", res.uroven], ["Proficiency Bonus", sg(res.pb)], ["HP (průměr)", res.hp],
              ["Hit Dice", Object.entries(res.kostky || {}).map(([k, v]) => `${v}${k}`).join(" + ")],
              ["AC (bez zbroje)", res.ac], ["Initiative", sg(res.iniciativa)], ["Speed", `${res.rychlost} ft.`],
              ["Útoky v akci Attack", res.utoky_za_akci]].map(([l, v]) => (
              <div key={String(l)} className="mk-stat"><small>{l}</small><b>{v}</b></div>
            ))}
          </div>

          {!!res.prerekvizity.length && (
            <section><h4>Předpoklady multiclassu (13+)</h4>
              {res.prerekvizity.map((p) => (
                <div key={p.trida} className={"mk-pre " + (p.splneno === false ? "bad" : "ok")}>
                  {p.splneno === false ? <X size={13} /> : <Check size={13} />} <b>{p.trida}</b>: potřebuje {p.atributy.map((a) => `${a} 13+`).join(p.rezim === "all" ? " a " : " nebo ")}
                  {" "}<span className="text-[var(--ink-3)]">(máš {p.atributy.map((a) => `${a} ${atr[a]}`).join(", ")})</span>
                  {p.splneno === false && <b> – nesplněno</b>}
                </div>
              ))}
            </section>
          )}

          <section><h4>Záchrany a trénink</h4>
            <p>Zdatnost v záchranách (z {rows[0]?.trida}): <b>{res.zachrany_zdatnost.join(", ") || "—"}</b></p>
            <p className="mk-saves">{AB.map((a) => <span key={a}>{a} <b>{sg(res.zachrany[a] ?? 0)}</b></span>)}</p>
            <p>Zbroje: <b>{res.trenink?.armor || "—"}</b><br />Zbraně: <b>{res.trenink?.weapons || "—"}</b></p>
          </section>

          <section><h4>Co dává každé povolání</h4>
            {res.zdatnosti.map((z) => (
              <div key={z.trida} className="mb-2"><b>{z.trida}</b> <small className="text-[var(--ink-3)]">({z.typ})</small>
                <ul>{z.polozky.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
          </section>

          {!!res.kouzla?.length && (
            <section><h4>Kouzlení</h4>
              <table className="mk-slots"><thead><tr><th>Spell slots</th>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <th key={i}>{i}.</th>)}<th>Obnova</th></tr></thead>
                <tbody>
                  {res.sloty?.some((x) => x) && (
                    <tr><td>{res.kouzelnicka_uroven != null ? `Spellcasting (Multiclass Spellcaster, úroveň ${res.kouzelnicka_uroven})` : "Spellcasting"}</td>
                      {res.sloty.map((n, i) => <td key={i} className={n ? "has" : ""}>{n || "—"}</td>)}<td>Long Rest</td></tr>
                  )}
                  {res.pact && (
                    <tr><td>Pact Magic (Warlock)</td>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <td key={i} className={i === res.pact!.uroven ? "has" : ""}>{i === res.pact!.uroven ? res.pact!.pocet : "—"}</td>)}<td>Short Rest</td></tr>
                  )}
                </tbody></table>
              {res.kouzelnicka_uroven != null && (
                <p className="text-[12px] text-[var(--ink-3)]">Sloty se počítají společně (plní kouzelníci celé úrovně, Paladin/Ranger/Artificer polovinu nahoru, Eldritch Knight/Arcane Trickster třetinu dolů). Kouzla ale připravuješ za každé povolání zvlášť jen do úrovně, kterou by mělo samo – vyšší sloty můžeš použít pro kouzla nižší úrovně.</p>
              )}
              {res.pact && res.sloty?.some((x) => x) && (
                <p className="text-[12px] text-[var(--ink-3)]">Pact sloty i sloty Spellcasting můžeš použít pro kouzla připravená z kteréhokoli z těchto povolání.</p>
              )}
              {res.kouzla.map((k) => <KouzlaTridy key={k.trida} k={k} />)}
            </section>
          )}

          {(!!res.res?.length || !!res.zdroje?.length) && (
            <section><h4>Zdroje a počty</h4>
              <p className="mk-chips">
                {res.res.map((r) => <span key={r.nazev} className="chip">{r.nazev}: {r.hodnota}</span>)}
                {res.zdroje.filter((z) => !res.res.some((r) => r.nazev.endsWith(z.nazev))).map((z) =>
                  <span key={z.nazev} className="chip">{z.nazev}: {z.max} ({z.obnova === "short" ? "Short Rest" : "Long Rest"})</span>)}
              </p>
            </section>
          )}

          <section><h4>Schopnosti povolání</h4>
            {rows.filter((r) => r.trida).map((r) => (
              <p key={r.trida}><b>{r.trida} {r.uroven}{r.podtrida ? ` (${r.podtrida})` : ""}:</b>{" "}
                {res.features.filter((f) => f.zdroj === r.trida || f.zdroj === r.podtrida).map((f) => `${f.nazev} (${f.uroven})`).join(", ") || "—"}</p>
            ))}
          </section>

          {druh && (
            <section><h4>Druh: {druh}</h4>
              <p>{[res.overview?.species_typ, res.overview?.velikost].filter(Boolean).join(" · ")}
                {res.overview?.smysly?.length ? <> · {res.overview.smysly.join(", ")}</> : null}</p>
              <p>Rysy: {res.species_rysy.join(", ") || "—"}</p>
            </section>
          )}

          {(!!res.poznamky.length || !!res.chybejici_volby?.length) && (
            <section><h4>Poznámky</h4>
              <ul>
                {res.poznamky.map((p) => <li key={p}>{p}</li>)}
                {!!res.chybejici_volby?.length && <li>Nevybrané volby (výpočet je bez nich): {res.chybejici_volby.map((v) => v.volba).join(", ")}.</li>}
                <li>HP počítá s plnou kostkou na 1. úrovni a průměrem dál; AC bez zbroje a štítu.</li>
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
