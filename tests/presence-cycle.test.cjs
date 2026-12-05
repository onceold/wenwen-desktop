const test = require("node:test");
const assert = require("node:assert/strict");
const { decide } = require("../packages/modules/autonomy/decision.cjs");
const {
  PresenceCycle,
  autoModes,
} = require("../packages/core-services/presence-cycle.cjs");
test("presence decision selects safe local modes without proactive permission", () => {
  const modes = new Set();
  for (const mode of autoModes) {
    const c = decide({ purpose: "presence", mode, idleSeconds: 0, hour: 12 });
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
      "rest",
    ].sort(),
  );
  assert.equal(
    decide({ purpose: "presence", mode: "rest", idleSeconds: 1000, hour: 12 })
      .mode,
    "rest",
  );
  assert.equal(
    decide({ purpose: "presence", mode: "rest", idleSeconds: 0, hour: 2 }).mode,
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
    ai: true,
    enabled: true,
    now: 1000,
    idleSeconds: 0,
    hour: 12,
  };
  cycle.load(JSON.stringify({ steps: [{ mode: "sway", seconds: 90 }] }));
  assert.equal(cycle.tick(input), "sway");
  assert.equal(cycle.tick({ ...input, now: 2000 }), "sway");
  assert.equal(calls, 1);
  assert.equal(cycle.tick({ ...input, visible: false, now: 3000 }), "idle");
  assert.equal(cycle.tick({ ...input, now: 4000 }), "idle");
  assert.equal(calls, 1);
  assert.equal(cycle.tick({ ...input, enabled: false, now: 5000 }), "idle");
  assert.equal(cycle.tick({ ...input, now: 100 }), "idle");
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
      ai: true,
      enabled: true,
      now: 1000,
      idleSeconds: 0,
      hour: 12,
    };
    cycle.load(JSON.stringify({ steps: [{ mode, seconds: 90 }] }));
    assert.equal(cycle.tick(input), mode);
    assert.equal(cycle.nextAt, 91000);
    assert.equal(cycle.tick({ ...input, now: 5000 }), "idle");
    cycle.choose(mode, 1000);
    assert.equal(cycle.tick({ ...input, now: 2000 }), mode);
    assert.equal(cycle.tick({ ...input, enabled: false, now: 3000 }), "idle");
  }
});
