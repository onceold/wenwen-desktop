const test = require("node:test");
const assert = require("node:assert/strict");
const { decide } = require("../packages/modules/autonomy/decision.cjs");
const {
  PresenceCycle,
} = require("../packages/core-services/presence-cycle.cjs");
test("presence decision selects safe local modes without proactive permission", () => {
  const modes = new Set();
  for (const sample of [
    0.1, 0.35, 0.5, 0.6, 0.72, 0.8, 0.87, 0.93, 0.96, 0.98, 0.99,
  ]) {
    const c = decide({ purpose: "presence", sample, idleSeconds: 0, hour: 12 });
    assert.equal(c.action, "idle_animation");
    modes.add(c.mode);
  }
  assert.deepEqual(
    [...modes].sort(),
    [
      "blink",
      "gaze",
      "hop",
      "idle",
      "stretch",
      "sway",
      "run",
      "crawl",
      "scratch",
      "hug-icon",
      "nibble-icon",
    ].sort(),
  );
  assert.equal(
    decide({ purpose: "presence", sample: 0.5, idleSeconds: 1000, hour: 12 })
      .mode,
    "rest",
  );
  assert.equal(
    decide({ purpose: "presence", sample: 0.5, idleSeconds: 0, hour: 2 }).mode,
    "rest",
  );
  assert.equal(
    decide({ purpose: "presence", sample: NaN, idleSeconds: 0, hour: 12 })
      .action,
    "nothing",
  );
});
test("presence cycle throttles transitions and resets on hiding, pause and clock rollback", () => {
  let calls = 0;
  const cycle = new PresenceCycle(() => {
    calls++;
    return { action: "idle_animation", confidence: 1, mode: "sway" };
  });
  const input = {
    visible: true,
    enabled: true,
    now: 1000,
    idleSeconds: 0,
    hour: 12,
  };
  assert.equal(cycle.tick(input), "sway");
  assert.equal(cycle.tick({ ...input, now: 2000 }), "sway");
  assert.equal(calls, 1);
  assert.equal(cycle.tick({ ...input, visible: false, now: 3000 }), "idle");
  assert.equal(cycle.tick({ ...input, now: 4000 }), "sway");
  assert.equal(calls, 2);
  assert.equal(cycle.tick({ ...input, enabled: false, now: 5000 }), "idle");
  assert.equal(cycle.tick({ ...input, now: 100 }), "sway");
  cycle.choose("rest", 100);
  assert.equal(cycle.tick({ ...input, now: 200 }), "rest");
  assert.throws(() => cycle.choose("execute", 200));
  assert.equal(cycle.tick({ ...input, now: NaN }), "idle");
});

test("animal modes support manual selection and automatic expiry", () => {
  for (const mode of ["run", "crawl", "scratch"]) {
    const cycle = new PresenceCycle(() => ({ action: "idle_animation", mode }));
    const input = {
      visible: true,
      enabled: true,
      now: 1000,
      idleSeconds: 0,
      hour: 12,
    };
    assert.equal(cycle.tick(input), mode);
    assert.equal(cycle.nextAt, 1000 + (mode === "run" ? 4000 : 6000));
    cycle.choose(mode, 1000);
    assert.equal(cycle.tick({ ...input, now: 2000 }), mode);
    assert.equal(cycle.tick({ ...input, enabled: false, now: 3000 }), "idle");
  }
});
