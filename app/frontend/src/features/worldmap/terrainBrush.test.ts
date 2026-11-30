import { describe, expect, it, vi } from "vitest";
import { brushOutput, brushStamp, isCoast, strokeCenters } from "./TerrainBrush";
vi.mock("leaflet", () => ({ default: {} }));

describe("terrain brush", () => {
  it("generates an ordered, gap-free path with bounded polygons", () => {
    const points = strokeCenters([0, 0], [60, 80], 25);
    expect(points).toEqual([[15, 20], [30, 40], [45, 60], [60, 80]]);
    expect(strokeCenters([0, 0], [2, 0], 25)).toEqual([]);
    const stamp = brushStamp([1, 1], 10, 20, 15, "les");
    expect(stamp).toMatchObject({ typ: "les", stetec: true });
    expect(stamp.body).toHaveLength(20);
    expect(stamp.body.every(([x, y]) => x >= 0 && x <= 20 && y >= 0 && y <= 15)).toBe(true);
  });
  it("keeps coastline and biome edits in distinct geometry layers", () => {
    expect(isCoast("les")).toBe(false);
    expect(isCoast("jezero")).toBe(true);
    expect(brushOutput("hory", true)).toBe("louky");
    expect(brushOutput("jezero", true)).toBe("pevnina");
    expect(brushOutput("pevnina", true)).toBe("jezero");
  });
});
