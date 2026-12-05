const test = require("node:test");
const assert = require("node:assert/strict");
const { decide } = require("../packages/modules/autonomy/decision.cjs");
const {
  PresenceCycle,
  parsePlan,
  modes,
} = require("../packages/core-services/presence-cycle.cjs");
const input = {
  visible: true,
  enabled: true,
  ai: true,
  idleSeconds: 0,
  hour: 12,
};
const tick = (cycle, now, patch) => cycle.tick({ ...input, now, ...patch });
const steps = [
  { mode: "hop", seconds: 180 },
  { mode: "rest", seconds: 300 },
  { mode: "gaze", seconds: 90 },
];
const answer = JSON.stringify({ steps });
test("no model decision means no random rotation over 10 minutes", () => {
  let calls = 0;
  const cycle = new PresenceCycle(() => {
    calls++;
    return { action: "idle_animation", mode: "hop" };
  });
  for (let now = 1000; now < 601000; now += 1000)
    assert.equal(tick(cycle, now), "idle");
  assert.equal(calls, 0);
});
test("only bounded, supported model plans are accepted", () => {
  assert.deepEqual(parsePlan(answer), steps);
  for (const bad of [
    null,
    {},
    { steps: [] },
    { steps: Array(13).fill(steps[0]) },
    ...["hug-icon", "nibble-icon", "shell", "toString"].map((mode) => ({
      steps: [{ mode, seconds: 90 }],
    })),
    ...[0, 89, 301, 90.5, "90"].map((seconds) => ({
      steps: [{ mode: "idle", seconds }],
    })),
  ])
    assert.throws(() => parsePlan(JSON.stringify(bad)));
});
test("short actions settle, AI controls spacing, long pauses never catch up in a burst", () => {
  const cycle = new PresenceCycle(decide);
  cycle.load(answer);
  assert.equal(tick(cycle, 1000), "hop");
  assert.equal(tick(cycle, 3000), "idle");
  assert.equal(tick(cycle, 180999), "idle");
  assert.equal(tick(cycle, 181000), "rest");
  assert.equal(tick(cycle, 480999), "rest");
  assert.equal(tick(cycle, 3600000), "gaze");
  assert.equal(tick(cycle, 3606000), "idle");
  assert.equal(tick(cycle, 3689999), "idle");
  assert.equal(tick(cycle, 3690000), "hop");
});
test("manual modes, drag, hiding and clock rollback cannot accelerate automatic actions", () => {
  const cycle = new PresenceCycle(decide);
  cycle.load(answer);
  assert.equal(tick(cycle, 1000, { blocked: true }), "idle");
  assert.equal(tick(cycle, 2000), "hop");
  for (const mode of modes) {
    cycle.choose(mode, 2500);
    assert.equal(tick(cycle, 2600), mode);
  }
  assert.throws(() => cycle.choose("execute", 2800));
  cycle.choose("auto", 3000);
  assert.equal(tick(cycle, 3000), "idle");
  assert.equal(tick(cycle, 5000, { visible: false }), "idle");
  assert.equal(tick(cycle, 6000), "idle");
  assert.equal(tick(cycle, 100), "idle");
  assert.equal(tick(cycle, 200, { enabled: false }), "idle");
  assert.equal(tick(cycle, NaN), "idle");
});
