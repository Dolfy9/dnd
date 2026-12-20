import { PX } from "../../boj/components/MapV2Layers";
import { rulerDistance, type Cell } from "../state/basicMap";
import "./basicMap.css";

const center = (n: number) => (n + .5) * PX;

export function BasicGridLines({ columns, rows }: { columns: number; rows: number }) {
  const d = [
    ...Array.from({ length: columns + 1 }, (_, i) => `M${i * PX},0V${rows * PX}`),
    ...Array.from({ length: rows + 1 }, (_, i) => `M0,${i * PX}H${columns * PX}`),
  ].join("");
  return <path className="basic-map-grid" d={d} pointerEvents="none" />;
}

export function BasicRulerLine({ line }: { line: { from: Cell; to: Cell } }) {
  const ruler = rulerDistance(line.from, line.to);
  return <g className="basic-map-ruler" pointerEvents="none">
    <line x1={center(line.from.x)} y1={center(line.from.y)} x2={center(line.to.x)} y2={center(line.to.y)} />
    <circle cx={center(line.from.x)} cy={center(line.from.y)} r="2" />
    <circle cx={center(line.to.x)} cy={center(line.to.y)} r="2" />
    <text x={center((line.from.x + line.to.x) / 2)} y={center((line.from.y + line.to.y) / 2) - 5}
      textAnchor="middle">{ruler.feet} ft · {ruler.squares} pol.</text>
  </g>;
}
