/* Média na obrazovce: obrázek, textový handout, hráčská stránka. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { imageSrc, scrollOffset } from "../model";
import type { DisplayContent, DisplayResolved } from "../types";

export function ImageScreen({ content, resolved }: { content: DisplayContent; resolved?: DisplayResolved }) {
  const src = imageSrc(content.image, resolved?.src);
  const [err, setErr] = useState(false);
  useEffect(() => setErr(false), [src]);
  if (!src || err) {
    return (
      <div className="obr-idle-screen">
        <h1 className="obr-logo">Montelien</h1>
        <div className="obr-subtitle">{src ? "Obrázek se nepodařilo načíst" : "Bez obrázku"}</div>
      </div>
    );
  }
  return (
    <div className="obr-image">
      <img className="obr-image-bg" src={src} alt="" aria-hidden />
      <img className={`obr-image-main${content.options.kenburns ? " kenburns" : ""}`}
           src={src} alt={content.title} onError={() => setErr(true)} />
      {content.title && <div className="obr-caption">{content.title}</div>}
    </div>
  );
}

/** Plynulý scroll řízený DM (scroll 0..1), fallback na animovaný scrollTop. */
function useSmoothScroll(scroll: number) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: scrollOffset(scroll, el.scrollHeight, el.clientHeight), behavior: "smooth" });
  }, [scroll]);
  return ref;
}

/** Auto-fit fontu: zmenšuj, dokud obsah přetéká (krok 1px, min 20px). */
function useAutoFitFont(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(56);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let s = 56;
    el.style.fontSize = `${s}px`;
    while (s > 20 && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) {
      s -= 2;
      el.style.fontSize = `${s}px`;
    }
    setSize(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ref, size };
}

export function TextScreen({ content, resolved }: { content: DisplayContent; resolved?: DisplayResolved }) {
  const scroll = useSmoothScroll(content.scroll);
  const fit = useAutoFitFont([resolved?.html]);
  return (
    <div className="obr-text">
      <div className="obr-paper">
        {content.title && <h1 className="obr-paper-title">{content.title}</h1>}
        <div ref={scroll} className="obr-paper-body obr-scroll">
          <div ref={fit.ref} className="obr-prose"
               dangerouslySetInnerHTML={{ __html: resolved?.html || "" }} />
        </div>
      </div>
    </div>
  );
}

export function PageScreen({ content, resolved }: { content: DisplayContent; resolved?: DisplayResolved }) {
  const scroll = useSmoothScroll(content.scroll);
  const fit = useAutoFitFont([resolved?.html]);
  return (
    <div className="obr-page">
      {resolved?.title && <h1 className="obr-page-title">{resolved.title}</h1>}
      <div ref={scroll} className="obr-page-body obr-scroll">
        <div ref={fit.ref} className="obr-prose obr-prose-page"
             dangerouslySetInnerHTML={{ __html: resolved?.html || "" }} />
      </div>
    </div>
  );
}
