const test = require("node:test");
const assert = require("node:assert/strict");
const { travelStep } = require("../packages/core-services/pet-travel.cjs");
test("run follows direction and brakes at both work-area edges", () => {
  const area = { x: -1000, width: 1000 };
  assert.equal(travelStep(-500, -1, area, 230, 0.1).x, -514);
  assert.equal(travelStep(-500, 1, area, 230, 0.1).x, -486);
  for (const direction of [-1, 1]) {
    let x = direction < 0 ? -990 : -240;
    let result;
    for (let i = 0; i < 200; i++) {
      result = travelStep(x, direction, area, 230, 0.03);
      x = result.x;
      assert.ok(x >= -1000 && x <= -230);
      if (result.stopped) break;
    }
    assert.equal(result.stopped, true);
    assert.equal(x, direction < 0 ? -1000 : -230);
  }
});
test("travel handles narrow screens and caps delayed ticks", () => {
  assert.equal(travelStep(10, 1, { x: 0, width: 100 }, 230, 0.03).x, 0);
  assert.ok(travelStep(300, 1, { x: 0, width: 1920 }, 230, 10).x <= 314);
});
