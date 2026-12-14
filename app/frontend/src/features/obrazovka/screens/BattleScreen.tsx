/* Boj na obrazovce: mapa přes BattleMap (read-only, dm=false) + iniciativní lišta. */
import { useEffect } from "react";
import type { BattleMapData, FxEvent, StavBoje } from "../../boj/types";
import BattleMap from "../../boj/components/BattleMap";
import type { CameraRect } from "../../boj/components/MapCamera";
import { MiniCoin } from "../../boj/components/InitiativeBar";
import { SIDE_STYLE } from "../../boj/components/visual";
import { activeToken, initiativeList, publicHp } from "../model";
import type { DisplayOptions } from "../types";

const noop = () => {};

export function BattleScreen({ S, map, options, fx, camera }: {
  S: StavBoje | null;
  map: BattleMapData | null;
  options: DisplayOptions;
  fx: { newFx: FxEvent[]; markFx: (ids: string[]) => void };
  camera?: CameraRect | null;
}) {
  const wholeMap = options.camera === "cela";
  const followTurn = options.camera === "tah";
  // "Celá mapa": drž náhled fitnutý i při změně tahu
  useEffect(() => {
    if (!wholeMap) return;
    const t = setTimeout(() => window.dispatchEvent(new Event("boj-fit")), 60);
    return () => clearTimeout(t);
  }, [wholeMap, map?.id, S?.turn]);

  if (!S || !map) {
    return (
      <div className="obr-idle-screen">
        <h1 className="obr-logo">Montelien</h1>
        <div className="obr-subtitle">Načítám boj…</div>
      </div>
    );
  }

  const list = initiativeList(S);
  const active = activeToken(S);
  const bottom = options.layout === "dole";

  return (
    <div className={`obr-battle${bottom ? " obr-battle-bottom" : ""}`}>
      <div className="obr-battle-map">
        <BattleMap
          bid={`display-${map.id || "map"}`} S={S} map={map}
          dm={false} tool="select" sel={null} selSet={undefined}
          targeting={null} zonePlace={null} moveAtk={null}
          names={options.names ? "always" : "hover"}
          hideHp={!options.hp}
          followTurn={followTurn}
          camera={options.camera === "pj" ? camera ?? null : null}
          chrome={false}
          fx={fx.newFx} onFxDone={fx.markFx}
          onSelect={noop} onInspect={noop} onDrop={noop} onTarget={noop}
          onArea={noop} onZone={noop} onCancelMode={noop}
        />
      </div>
      {list.length > 0 && (
        <aside className="obr-rail">
          <div className="obr-rail-round">{(S.turn ?? -1) < 0 || !S.round ? "Příprava" : `Kolo ${S.round}`}</div>
          <ol>
            {list.map(t => {
              const on = t.id === active?.id;
              const side = SIDE_STYLE[t.side] || SIDE_STYLE.neutral;
              const hp = publicHp(t);
              return (
                <li key={t.id} className={`obr-rail-item${on ? " on" : ""}${t.dead ? " dead" : ""}`}
                    style={{ ["--side" as string]: side.ring }}>
                  <MiniCoin t={t} size={40} active={on} exact={t.side === "druzina"} hp={options.hp} />
                  <span className="obr-rail-text">
                    <span className="obr-rail-name">{t.nazev}</span>
                    {options.hp && <span className="obr-rail-hp">
                      {hp.kind === "exact" ? `${hp.hp}/${hp.max}` : hp.label}
                    </span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </aside>
      )}
    </div>
  );
}
