const test = require("node:test");
const assert = require("node:assert/strict");
const { decide } = require("../packages/modules/autonomy/decision.cjs");
const { ModuleHost } = require("../packages/core-services/module-host.cjs");
const input = {
  proactiveEnabled: true,
  policyAllowed: true,
  idleSeconds: 180,
  contextReliable: true,
  risk: false,
};
test("autonomy respects idle boundaries and defaults to silence", () => {
  for (const seconds of [0, 1, 179, 180, 900])
    assert.equal(
      decide({ ...input, idleSeconds: seconds }).action,
      "ask_to_listen",
    );
  for (const seconds of [901, -1, NaN, Infinity, "180"])
    assert.equal(decide({ ...input, idleSeconds: seconds }).action, "nothing");
  for (const patch of [
    { proactiveEnabled: false },
    { policyAllowed: false },
    { contextReliable: false },
    { risk: true },
  ])
    assert.equal(decide({ ...input, ...patch }).action, "nothing");
  for (const value of [undefined, null, {}, [], { ...input, risk: undefined }])
    assert.equal(decide(value).action, "nothing");
  const frozen = Object.freeze({ ...input });
  assert.deepEqual(decide(frozen), decide(frozen));
});
test("autonomy refuses AI access to desktop icons", () => {
  assert.equal(
    decide({ purpose: "presence", mode: "hug-icon", idleSeconds: 0, hour: 12 })
      .action,
    "nothing",
  );
  assert.equal(
    decide({
      purpose: "presence",
      mode: "nibble-icon",
      idleSeconds: 0,
      hour: 12,
    }).action,
    "nothing",
  );
});
test("host evaluates only running modules; invalid/async output fails closed", async () => {
  const host = new ModuleHost(() => ({ logger: { info() {} } }));
  const module = {
    id: "autonomy",
    apiVersion: 1,
    permissions: [],
    start() {},
    decide,
  };
  host.register(module);
  assert.equal(host.evaluate("autonomy", input).action, "nothing");
  await host.enable("autonomy");
  assert.equal(host.evaluate("autonomy", input).action, "ask_to_listen");
  await host.disable("autonomy");
  assert.equal(host.evaluate("autonomy", input).action, "nothing");
  for (const output of [
    { action: "shell", confidence: 1 },
    { action: "ask_to_listen", confidence: 0.5 },
    { action: "ask_to_listen", confidence: 1, text: "a".repeat(121) },
    null,
  ]) {
    const h = new ModuleHost(() => ({}));
    h.register({ ...module, decide: () => output });
    await h.enable("autonomy");
    assert.equal(h.evaluate("autonomy", input).action, "nothing");
  }
});

test("host isolates decision inputs, exceptions and promise results", async () => {
  for (const decide of [
    () => {
      throw Error("failed");
    },
    () => Promise.reject(Error("async unsupported")),
  ]) {
    const h = new ModuleHost(() => ({}));
    h.register({
      id: "decision",
      apiVersion: 1,
      permissions: [],
      start() {},
      decide,
    });
    await h.enable("decision");
    assert.equal(h.evaluate("decision", input).action, "nothing");
  }
  const h = new ModuleHost(() => ({}));
  h.register({
    id: "decision",
    apiVersion: 1,
    permissions: [],
    start() {},
    decide(i) {
      i.idleSeconds = 0;
      return { action: "nothing", confidence: 1 };
    },
  });
  await h.enable("decision");
  h.evaluate("decision", input);
  assert.equal(input.idleSeconds, 180);
});

test("host validates optional animation mode", async () => {
  const h = new ModuleHost(() => ({ logger: { info() {} } }));
  h.register({ ...require("../packages/modules/autonomy/index.cjs") });
  await h.enable("autonomy");
  assert.equal(
    h.evaluate("autonomy", {
      purpose: "presence",
      mode: "sway",
      idleSeconds: 0,
      hour: 12,
    }).mode,
    "sway",
  );
});
