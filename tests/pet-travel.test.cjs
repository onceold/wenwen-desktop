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
const {
  groundPosition,
  dragPosition,
} = require("../packages/core-services/pet-travel.cjs");
test("ground uses work-area bottom including negative display coordinates", () => {
  assert.equal(groundPosition({ y: 0, height: 1040 }, "run"), 807);
  assert.equal(groundPosition({ y: -900, height: 860 }, "idle"), -285);
});
test("drag follows cursor delta and clamps to a visible display", () => {
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.deepEqual(
    dragPosition(
      { x: 200, y: 300 },
      { x: 400, y: 400 },
      { x: 450, y: 430 },
      areas,
    ),
    { x: 250, y: 330 },
  );
  assert.deepEqual(
    dragPosition(
      { x: 200, y: 300 },
      { x: 400, y: 400 },
      { x: -9999, y: -9999 },
      areas,
    ),
    { x: 0, y: 0 },
  );
});
const { fallStep } = require("../packages/core-services/pet-travel.cjs");
test("release accelerates toward ground and never overshoots", () => {
  let y = 100,
    speed = 0;
  const first = fallStep(y, speed, 700, 0.03);
  assert.ok(first.y > 100 && first.y < 110);
  for (let i = 0; i < 200; i++) {
    const next = fallStep(y, speed, 700, 0.03);
    y = next.y;
    speed = next.speed;
    if (next.landed) break;
  }
  assert.equal(y, 700);
  assert.equal(fallStep(710, 0, 700, 0.03).y, 700);
});
