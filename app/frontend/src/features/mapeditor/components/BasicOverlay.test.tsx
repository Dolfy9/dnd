import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BasicGridLines, BasicRulerLine } from "./BasicOverlay";

describe("basic map overlays", () => {
  it("draws a line for every cell border", () => {
    const html = renderToStaticMarkup(<svg><BasicGridLines columns={2} rows={1} /></svg>);
    expect(html).toContain("basic-map-grid");
    expect((html.match(/M/g) || []).length).toBe(5);
  });
  it("labels the shared ruler with feet and squares", () => {
    const html = renderToStaticMarkup(<svg><BasicRulerLine line={{ from: { x: 0, y: 0 }, to: { x: 3, y: 1 } }} /></svg>);
    expect(html).toContain("15 ft · 3 pol.");
  });
});
