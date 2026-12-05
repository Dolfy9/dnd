import { expect, it } from "vitest";
import { FIT, moveCamera } from "./basicCamera";

const size = { x: 240, y: 120 };
it("zooms into the point under the cursor and pans within map bounds", () => {
  const cursor = { x: 80, y: 40 };
  const zoomed = moveCamera(FIT, size, cursor, cursor, 2);
  expect(zoomed).toEqual({ x: 40, y: 20, zoom: 2 });
  expect(moveCamera(zoomed, size, cursor, { x: 200, y: -20 })).toEqual({ x: 0, y: 60, zoom: 2 });
  expect(moveCamera(zoomed, size, cursor, cursor, .1)).toEqual(FIT);
});

it("combines a moving pinch midpoint with its scale change", () => {
  expect(moveCamera({ x: 20, y: 20, zoom: 2 }, size, { x: 70, y: 40 }, { x: 80, y: 50 }, 2))
    .toEqual({ x: 40, y: 25, zoom: 4 });
});
