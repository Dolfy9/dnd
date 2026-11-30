import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

export type SpeciesImages = { obrazky?: string[]; nahledy?: string[] };

export function SpeciesImage({ src, name, className }: { src?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed
    ? <img className={className} src={src} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="druh-image-empty" role="img" aria-label={`${name} – obrázek není k dispozici`}>Obrázek není k dispozici</span>;
}

export function SpeciesCard({ species }: { species: SpeciesImages & { name: string; url: string; velikost?: string; rychlost?: string; zdroj?: string } }) {
  const [index, setIndex] = useState(0);
  const images = species.obrazky || [];
  const current = index % (images.length || 1);
  return <article className="kampan-card druh-card card">
    <SpeciesImage src={species.nahledy?.[current] || images[current]} name={species.name} className="cover" />
    <div className="kampan-card-grad" />
    <Link to={species.url} className="druh-card-link" aria-label={`Otevřít druh ${species.name}`}>
      <div className="kampan-card-body">
        <div className="spacer" />
        <h2>{species.name}</h2>
        <div className="druh-chips">{[species.velikost, species.rychlost, species.zdroj].filter(Boolean).map((v, i) => <span className="chip" key={i}>{v}</span>)}</div>
      </div>
    </Link>
    {images.length > 1 && <div className="druh-card-controls" aria-label={`Obrázky druhu ${species.name}`}>
      <button type="button" onClick={() => setIndex((current + images.length - 1) % images.length)} aria-label={`Předchozí obrázek: ${species.name}`}>‹</button>
      {images.map((_, i) => <button type="button" key={i} aria-label={`Obrázek ${i + 1}: ${species.name}`} aria-pressed={i === current} onClick={() => setIndex(i)}>●</button>)}
      <button type="button" onClick={() => setIndex((current + 1) % images.length)} aria-label={`Další obrázek: ${species.name}`}>›</button>
    </div>}
  </article>;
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
