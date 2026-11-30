import { ChevronLeft, ChevronRight } from "lucide-react";
import "./imageArrows.css";

export default function ImageArrows({ name, step }: { name: string; step: (delta: number) => void }) {
  return <div className="image-arrows" role="group" aria-label={`Obrázky: ${name}`}>
    <button type="button" aria-label={`Předchozí obrázek: ${name}`} onClick={() => step(-1)}><ChevronLeft aria-hidden="true" /></button>
    <button type="button" aria-label={`Další obrázek: ${name}`} onClick={() => step(1)}><ChevronRight aria-hidden="true" /></button>
  </div>;
}
