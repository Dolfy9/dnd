import { useEffect, useRef, useState } from "react";

export type SpeciesImages = { obrazky?: string[]; nahledy?: string[] };

export function SpeciesImage({ src, name, className }: { src?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed
    ? <img className={className} src={src} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="druh-image-empty" role="img" aria-label={`${name} – obrázek není k dispozici`}>Obrázek není k dispozici</span>;
}

export default function SpeciesGallery({ name, obrazky = [], nahledy = [] }: SpeciesImages & { name: string }) {
  const [selected, setSelected] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = selected === null ? null : selected % (obrazky.length || 1);
  useEffect(() => {
    if (current !== null && !dialog.current?.open) dialog.current?.showModal();
    if (current === null && dialog.current?.open) dialog.current.close();
  }, [current]);
  if (!obrazky.length) return null;
  const step = (delta: number) => setSelected(((current ?? 0) + delta + obrazky.length) % obrazky.length);
  return <section className="druh-gallery" aria-label={`Galerie druhu ${name}`}>
    <h2 className="font-head text-xl mb-3">Galerie</h2>
    <div className="druh-gallery-grid">{obrazky.map((src, i) => <button key={src} type="button" onClick={() => setSelected(i)} aria-label={`Zvětšit obrázek ${i + 1}: ${name}`}>
      <SpeciesImage src={nahledy[i] || src} name={`${name} – obrázek ${i + 1}`} />
    </button>)}</div>
    <dialog ref={dialog} className="druh-lightbox" aria-label={`Galerie: ${name}`} onCancel={() => setSelected(null)} onClose={() => setSelected(null)} onClick={e => { if (e.target === e.currentTarget) setSelected(null); }} onKeyDown={e => {
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    }}>
      <div className="druh-lightbox-toolbar">
        <span aria-live="polite">{name} · {(current ?? 0) + 1} / {obrazky.length}</span>
        <button type="button" className="btn" onClick={() => setSelected(null)} autoFocus>Zavřít</button>
      </div>
      {current !== null && <SpeciesImage key={obrazky[current]} src={obrazky[current]} name={`${name} – obrázek ${current + 1}`} />}
      {obrazky.length > 1 && <div className="druh-lightbox-toolbar">
        <button type="button" className="btn" onClick={() => step(-1)}>← Předchozí</button>
        <button type="button" className="btn" onClick={() => step(1)}>Další →</button>
      </div>}
    </dialog>
  </section>;
}
