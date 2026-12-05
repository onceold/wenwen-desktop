const { test } = require("node:test");
const assert = require("node:assert/strict");
const { beside } = require("../apps/desktop/placement.cjs");
test("menus switch sides and clamp to each display, including negative origins", () => {
  for (const x of [-1920, 0, 1920])
    for (const y of [-900, 0]) {
      const area = { x, y, width: 1280, height: 720 };
      for (const dx of [0, 340, 650, 1050]) {
        const anchor = { x: x + dx, y: y + 450, width: 230, height: 270 };
        const w = beside(anchor, area, 352, 472);
        assert.ok(w.x >= x && w.x + w.width <= x + 1280);
        assert.ok(w.y >= y && w.y + w.height <= y + 720);
        assert.ok(w.x + w.width <= anchor.x || w.x >= anchor.x + 230);
      }
    }
});
