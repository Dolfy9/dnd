/* Iniciativa na celou obrazovku: velký seznam, aktivní hrdina, HP jen veřejně. */
import { useLayoutEffect, useRef } from "react";
import type { StavBoje, Token } from "../../boj/types";
import { MiniCoin } from "../../boj/components/InitiativeBar";
import ConditionIcon from "../../boj/components/ConditionIcon";
import { SIDE_STYLE } from "../../boj/components/visual";
import { activeToken, initiativeList, publicHp, upcoming } from "../model";

export function hpBadge(t: Token) {
  const hp = publicHp(t);
  return hp.kind === "exact"
    ? <span className="obr-init-hp" data-hp="exact">{hp.hp}<i>/{hp.max}</i></span>
    : <span className="obr-init-hp" data-hp="bucket">{hp.label}</span>;
}

export function InitiativeScreen({ S, battleName }: { S: StavBoje | null; battleName?: string }) {
  const list = initiativeList(S);
  const active = activeToken(S);
  const next = upcoming(S, 2);

  // FLIP: plynulé přeskládání pořadí
  const items = useRef<Record<string, HTMLLIElement | null>>({});
  const prevTop = useRef<Record<string, number>>({});
  useLayoutEffect(() => {
    for (const t of list) {
      const el = items.current[t.id];
      if (!el) continue;
      const now = el.getBoundingClientRect().top;
      const was = prevTop.current[t.id];
      if (was != null && was !== now) {
        el.style.transform = `translateY(${was - now}px)`;
        el.style.transition = "none";
        requestAnimationFrame(() => {
          el.style.transition = "transform .45s ease";
          el.style.transform = "";
        });
      }
      prevTop.current[t.id] = now;
    }
  }, [list.map(t => t.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!S || !list.length) {
    return (
      <div className="obr-init obr-init-empty">
        <h1 className="obr-logo">Montelien</h1>
        <div className="obr-subtitle">Čeká se na boj…</div>
      </div>
    );
  }

  return (
    <div className="obr-init">
      <header className="obr-init-head">
        <span className="obr-init-battle">{battleName || "Boj"}</span>
        <span className="obr-init-round">Kolo {S.round || 0}</span>
      </header>
      <ol className="obr-init-list">
        {list.map((t, idx) => {
          const on = t.id === active?.id;
          const side = SIDE_STYLE[t.side] || SIDE_STYLE.neutral;
          return (
            <li key={t.id} ref={el => { items.current[t.id] = el; }}
                className={`obr-init-item${on ? " on" : ""}${t.dead ? " dead" : ""}`}
                style={{ ["--side" as string]: side.ring }}>
              <span className="obr-init-ord">{idx + 1}</span>
              <MiniCoin t={t} size={on ? 96 : 56} active={on} exact={t.side === "druzina"} />
              <span className="obr-init-name">{t.nazev}</span>
              <span className="obr-init-conds">
                {(t.cond || []).slice(0, 5).map((c, i) => <ConditionIcon key={i} n={c.n} lvl={c.lvl} size={on ? 22 : 16} />)}
                {t.conc ? <span className="obr-init-conc" title={`Concentration: ${t.conc}`}>◈</span> : null}
                {t.dying && !t.dead ? <span className="obr-init-dying">umírá</span> : null}
              </span>
              {hpBadge(t)}
            </li>
          );
        })}
      </ol>
      {next.length > 0 && (
        <footer className="obr-init-next">
          Další na řadě: {next.map(t => t.nazev).join(" · ")}
        </footer>
      )}
    </div>
  );
}
