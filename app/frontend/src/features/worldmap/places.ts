import L from "leaflet";

export interface WorldPlace {
  nazev: string; x: number; y: number; typ: string; jistota: string;
  odkaz?: string; pozn?: string; hlavni_mesto?: boolean; popisek?: { text?: string; skryt?: boolean }; ilustraceId?: string;
}

export const placeArtId = (place: WorldPlace) => place.ilustraceId ?? JSON.stringify([place.nazev, place.x, place.y]);

export function placeKind({ typ, nazev, hlavni_mesto, pozn }: WorldPlace) {
  if (typ === "zeme") return "territory";
  if (typ === "more") return "water";
  if (typ === "sidlo") return "village";
  if (typ !== "mesto") return "landmark";
  if (/^Hrad|^Pevnost|^Opevněné/i.test(nazev)) return "castle";
  if (/přístav/i.test(pozn || "")) return "port";
  return hlavni_mesto ? "capital" : "town";
}

const glyphs: Record<string, string> = {
  village: '<circle cx="8" cy="8" r="2.5" fill="currentColor"/>',
  town: '<path d="M3 8 8 3l5 5v5H3Z M7 13v-3h2v3"/>',
  capital: '<path d="m2.5 5 3 2 2.5-4 2.5 4 3-2-1.5 7H4Z M5 14h6"/>',
  castle: '<path d="M3 13V4h2v2h2V4h2v2h2V4h2v9Z M7 13v-3h2v3"/>',
  port: '<path d="M8 5v8 M5 7h6 M2 10c1 5 11 5 12 0 M2 10l2 1m10-1-2 1"/><circle cx="8" cy="3.5" r="1.5"/>',
  landmark: '<path d="m8 2 5 6-5 6-5-6Z M8 6v4"/>',
  water: '<path d="M2 6q2-2 4 0t4 0t4 0M2 10q2-2 4 0t4 0t4 0"/>',
  territory: '<path d="M4 14V3m0 1h8l-2 3 2 3H4"/>',
};

export function placeIcon(p: WorldPlace, extra = "") {
  const kind = placeKind(p), size = kind === "village" ? 15 : 22;
  return L.divIcon({ className: `world-pin world-pin-${kind} ${extra}`, iconSize: [size, size],
    html: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round">${glyphs[kind]}</svg>` });
}

export type Box = [number, number, number, number];
export type LabelPoint = { id: number; x: number; y: number; w: number; h: number; radius: number; priority: number };
const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function placeLabels(points: LabelPoint[], obstacles: Box[], width: number, height: number) {
  const taken = obstacles.slice(), placed = new Map<number, Box>();
  for (const { id, x, y, w, h, radius, priority } of points.slice().sort((a, b) => b.priority - a.priority || a.id - b.id)) {
    const gap = radius + 4;
    const candidates: [number, number][] = [[x + gap, y - h / 2], [x - gap - w, y - h / 2],
      [x - w / 2, y - gap - h], [x - w / 2, y + gap]];
    if (priority === 1) candidates.unshift([x - w / 2, y - h / 2]);
    for (const [left, top] of candidates) {
      const box: Box = [left, top, left + w, top + h];
      if (left < 3 || top < 3 || box[2] > width - 3 || box[3] > height - 3 || taken.some((b) => overlaps(b, box))) continue;
      taken.push(box);
      placed.set(id, box);
      break;
    }
  }
  return placed;
}

const ranks: Record<string, number> = { capital: 6, castle: 5, town: 5, port: 5, landmark: 3, village: 2, territory: 1, water: 1 };
const minZoom: Record<string, number> = { capital: 0, castle: .65, town: .65, port: .65, territory: 0, water: 0, landmark: 1.15, village: 1.65 };
export const trailMinZoom = 1.15;

export function placeVisibleAtZoom(place: WorldPlace, zoom: number) {
  return place.hlavni_mesto || zoom >= minZoom[placeKind(place)];
}

export function addWorldPlaces(map: L.Map, items: WorldPlace[], height: number, onSelect: (p: WorldPlace) => void) {
  const markers = L.layerGroup().addTo(map), labels = L.layerGroup().addTo(map);
  function makePoints(records: WorldPlace[]) { return records.map((p, id) => {
    const kind = placeKind(p), ll: L.LatLngTuple = [height - p.y, p.x];
    const pin = L.marker(ll, { icon: placeIcon(p), title: p.nazev, alt: p.nazev, zIndexOffset: kind === "village" ? 0 : 100 });
    if (kind !== "territory") pin.on("click", () => onSelect(p));
    const text = document.createElement("span");
    text.className = `world-label-text world-label-${kind}`;
    const caption = p.popisek?.text || p.nazev;
    text.textContent = kind === "territory" ? caption.toLocaleUpperCase("cs") : caption;
    const label = L.marker(ll, { icon: L.divIcon({ html: text, className: "world-label", iconSize: [0, 0] }),
      interactive: false, keyboard: false, pane: "world-labels" });
    return { p, id, kind, ll, pin, text, label };
  }); }
  let points = makePoints(items);
  let shown = true, names = true, editing = false;
  let fitZoom = 0;
  const widths = new Map<number, [number, number]>();
  const pane = map.createPane("world-labels");
  pane.style.zIndex = "615";
  pane.style.pointerEvents = "none";
  const measure = document.createElement("div");
  measure.className = "world-label-measure";
  map.getContainer().appendChild(measure);
  function update() {
    labels.clearLayers();
    if (!shown || !Number.isFinite(map.getZoom())) return;
    const zoom = Math.max(0, map.getZoom() - fitZoom);
    const visible = points.filter(({ p, pin, kind }) => {
      const show = editing || placeVisibleAtZoom(p, zoom);
      if (kind !== "territory") {
        if (show && !markers.hasLayer(pin)) markers.addLayer(pin);
        else if (!show && markers.hasLayer(pin)) markers.removeLayer(pin);
      }
      return show;
    });
    if (!names) return;
    const size = map.getSize();
    const boxes: Box[] = [], candidates: LabelPoint[] = [];
    for (const { p, id, kind, ll, text } of visible) {
      const { x, y } = map.latLngToContainerPoint(ll), radius = kind === "village" ? 8 : kind === "territory" ? 0 : 11;
      if (x < -12 || y < -12 || x > size.x + 12 || y > size.y + 12) continue;
      if (radius) boxes.push([x - radius, y - radius, x + radius, y + radius]);
      if (p.popisek?.skryt || (kind === "village" && p.nazev === "Sídlo (bez jména)" && !p.popisek?.text)) continue;
      let dimensions = widths.get(id);
      if (!dimensions) {
        measure.replaceChildren(text.cloneNode(true));
        const r = measure.firstElementChild!.getBoundingClientRect();
        dimensions = [Math.ceil(r.width), Math.ceil(r.height)];
        widths.set(id, dimensions);
      }
      candidates.push({ id, x, y, radius, w: dimensions[0], h: dimensions[1], priority: p.hlavni_mesto ? 6 : ranks[kind] });
    }
    const placed = placeLabels(candidates, boxes, size.x, size.y);
    for (const { id, ll, text, label } of visible) {
      const box = placed.get(id);
      if (!box) continue;
      const { x, y } = map.latLngToContainerPoint(ll);
      text.style.transform = `translate(${box[0] - x}px, ${box[1] - y}px)`;
      label.addTo(labels);
    }
  }
  map.on("moveend zoomend resize", update);
  const onFonts = () => { widths.clear(); update(); };
  document.fonts?.addEventListener("loadingdone", onFonts);
  map.once("unload", () => document.fonts?.removeEventListener("loadingdone", onFonts));
  return {
    setItems(records: WorldPlace[]) {
      widths.clear(); markers.clearLayers();
      points = makePoints(records);
      update();
    },
    setVisibility(places: boolean, popisky: boolean, preview: boolean) {
      if (shown === places && names === popisky && editing === preview) return;
      shown = places; names = popisky; editing = preview;
      if (shown) markers.addTo(map); else markers.remove();
      update();
    },
    setFitZoom(z: number) { fitZoom = z; update(); },
  };
}
