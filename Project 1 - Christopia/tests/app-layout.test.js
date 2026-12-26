import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeApps } from "../core/shell/app-layout.js";
import { TOOLS } from "../shared/contracts/tools.js";

const matrix = TOOLS.find((app) => app.id === "matrix").size;
const plot = TOOLS.find((app) => app.id === "plotter").size;

test("the demo fits in one row at the desktop's full width in any launch order", () => {
  for (const sizes of [
    [matrix, matrix, plot],
    [matrix, plot, matrix],
    [plot, matrix, matrix],
  ]) {
    const slots = arrangeApps(sizes, 1168);
    assert.equal(slots.length, 3);
    let right = 0;
    for (const [i, slot] of slots.entries()) {
      assert.equal(slot.top, 0);
      assert.ok(slot.left >= right);
      assert.ok(slot.width >= sizes[i].minWidth && slot.width <= sizes[i].width);
      right = slot.left + slot.width;
    }
    assert.ok(right <= 1168);
  }
});

test("narrow desktops wrap below the tallest app before violating a minimum width", () => {
  const [a, b, c] = arrangeApps([plot, matrix, matrix], 868);
  assert.equal(a.top, b.top);
  assert.ok(c.top >= a.top + plot.height);
  assert.equal(c.left, 0);
  assert.equal(c.width, matrix.width);
  assert.deepEqual(arrangeApps([], 868), []);
});
