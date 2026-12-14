import { describe, expect, it } from "vitest";
import { basicRectFromCamera, viewBoxForRect, type Camera } from "./basicCamera";

const PX = 48, MW = 20 * PX, MH = 10 * PX; // mapa 20×10 buněk

describe("basicRectFromCamera", () => {
  it("celá mapa (zoom 1) → obdélník celé mapy", () => {
    const r = basicRectFromCamera({ x: 0, y: 0, zoom: 1 }, MW, MH, PX);
    expect(r).toEqual({ cx: 10, cy: 5, w: 20, h: 10 });
  });
  it("posunutý/zoomnutý pohled → střed a rozměr viewBoxu v buňkách", () => {
    const r = basicRectFromCamera({ x: 96, y: 48, zoom: 2 }, MW, MH, PX);
    // viewBox = 96 48 (960/2=480) (480/2=240) → 10×5 buněk se středem (96+240)/48=7, (48+120)/48=3.5
    expect(r).toEqual({ cx: 7, cy: 3.5, w: 10, h: 5 });
  });
  it("clampnutá kamera na okraji", () => {
    const r = basicRectFromCamera({ x: MW / 2, y: MH / 2, zoom: 2 }, MW, MH, PX);
    expect(r.w).toBeCloseTo(10); expect(r.h).toBeCloseTo(5);
    expect(r.cx).toBeCloseTo(15); expect(r.cy).toBeCloseTo(7.5);
  });
});

describe("viewBoxForRect", () => {
  it("rect → px viewBox kolem středu", () => {
    expect(viewBoxForRect({ cx: 10, cy: 5, w: 20, h: 10 }, PX)).toEqual({ x: 0, y: 0, w: MW, h: MH });
    expect(viewBoxForRect({ cx: 7, cy: 3.5, w: 10, h: 5 }, PX))
      .toEqual({ x: 96, y: 48, w: 480, h: 240 });
  });
  it("round-trip kamera → rect → viewBox", () => {
    const cams: Camera[] = [{ x: 0, y: 0, zoom: 1 }, { x: 96, y: 48, zoom: 2 }, { x: 300, y: 200, zoom: 5 }];
    for (const c of cams) {
      const vb = viewBoxForRect(basicRectFromCamera(c, MW, MH, PX), PX);
      expect(vb.x).toBeCloseTo(c.x); expect(vb.y).toBeCloseTo(c.y);
      expect(vb.w).toBeCloseTo(MW / c.zoom); expect(vb.h).toBeCloseTo(MH / c.zoom);
    }
  });
});
