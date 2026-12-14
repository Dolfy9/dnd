import { describe, expect, it } from "vitest";
import { rectFromView, viewForRect } from "./MapCamera";

const PX = 48;

describe("rectFromView / viewForRect", () => {
  const view = { x: -120, y: 60, k: 1.25 };

  it("round-trip: rect → view → rect", () => {
    for (const [w, h] of [[1280, 800], [1920, 1080], [900, 1400], [400, 400]] as const) {
      const r = rectFromView(view, w, h, PX);
      const v2 = viewForRect(r, w, h, PX);
      expect(v2.x).toBeCloseTo(view.x, 6);
      expect(v2.y).toBeCloseTo(view.y, 6);
      expect(v2.k).toBeCloseTo(view.k, 6);
    }
  });

  it("viewForRect obsadí celý rect (contain) při jiném poměru stran", () => {
    // úzký rect (pohyb kamery v podlouhlém výřezu) → v širokém viewportu kraj navrchu/vlevo
    const r = { cx: 15, cy: 10, w: 20, h: 10 };
    const v = viewForRect(r, 1920, 1080, PX);
    // okraje rectu musí být uvnitř viewportu
    const left = (r.cx - r.w / 2) * PX * v.k + v.x;
    const right = (r.cx + r.w / 2) * PX * v.k + v.x;
    const top = (r.cy - r.h / 2) * PX * v.k + v.y;
    const bottom = (r.cy + r.h / 2) * PX * v.k + v.y;
    expect(left).toBeGreaterThanOrEqual(-0.01);
    expect(right).toBeLessThanOrEqual(1920.01);
    expect(top).toBeGreaterThanOrEqual(-0.01);
    expect(bottom).toBeLessThanOrEqual(1080.01);
    // a má být vycentrován
    expect((left + right) / 2).toBeCloseTo(960, 3);
    expect((top + bottom) / 2).toBeCloseTo(540, 3);
  });

  it("rectFromView vrací střed a rozměr v buňkách", () => {
    const v = { x: 100, y: 50, k: 2 };
    const r = rectFromView(v, 800, 600, PX);
    expect(r.cx).toBeCloseTo((800 / 2 - 100) / (2 * PX));
    expect(r.cy).toBeCloseTo((600 / 2 - 50) / (2 * PX));
    expect(r.w).toBeCloseTo(800 / (2 * PX));
    expect(r.h).toBeCloseTo(600 / (2 * PX));
  });
});
