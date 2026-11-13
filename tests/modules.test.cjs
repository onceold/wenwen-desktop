const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ModuleHost } = require("../packages/core-services/index.cjs");
const mod = (id, extra = {}) => ({
  id,
  name: id,
  version: "1.0.0",
  apiVersion: 1,
  start() {},
  ...extra,
});
test("依赖排序、缺失与循环检查，运行中依赖不可停用", async () => {
  const order = [];
  const h = new ModuleHost(() => ({}));
  h.register(
    mod("consumer", {
      requires: ["provider"],
      start() {
        order.push("consumer");
      },
    }),
  );
  h.register(
    mod("provider", {
      start() {
        order.push("provider");
      },
    }),
  );
  await h.startAll();
  assert.deepEqual(order, ["provider", "consumer"]);
  await assert.rejects(h.disable("provider"), /依赖/);
  await h.stopAll();
  const bad = new ModuleHost(() => ({}));
  bad.register(mod("a", { requires: ["b"] }));
  assert.throws(() => bad.validate(), /缺失/);
  bad.register(mod("b", { requires: ["a"] }));
  assert.throws(() => bad.validate(), /循环/);
});
test("并发启用只启动一次，超时撤销上下文并清理迟到资源", async () => {
  let starts = 0,
    cleaned = 0,
    signal;
  const h = new ModuleHost(() => ({}), { timeoutMs: 20 });
  h.register(
    mod("a", {
      async start(ctx) {
        starts++;
        signal = ctx.signal;
        await new Promise((r) => setTimeout(r, 50));
        return () => cleaned++;
      },
    }),
  );
  await Promise.all([h.enable("a"), h.enable("a")]);
  assert.equal(starts, 1);
  assert.equal(signal.aborted, true);
  assert.equal(h.list()[0].status, "error");
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(cleaned, 1);
});
test("权限声明校验，订阅自动释放，停用后上下文失效", async () => {
  let ctx,
    active = 0;
  const h = new ModuleHost(() => ({
    settings: { get: () => ({}) },
    events: {
      subscribe: () => {
        active++;
        return () => active--;
      },
    },
  }));
  assert.throws(
    () => h.register(mod("bad", { permissions: ["unknown"] })),
    /权限/,
  );
  h.register(
    mod("a", {
      permissions: ["events.subscribe"],
      start(c) {
        ctx = c;
        c.events.subscribe("settings.changed", () => {});
        assert.throws(() => c.settings.get(), /权限/);
      },
    }),
  );
  await h.enable("a");
  assert.equal(active, 1);
  await h.disable("a");
  assert.equal(active, 0);
  assert.throws(
    () => ctx.events.subscribe("settings.changed", () => {}),
    /失效/,
  );
});

test("桌宠表现模块消费 pet.changed 并在停用时释放订阅", async () => {
  const presence = require("../packages/modules/pet-presence/index.cjs");
  const listeners = new Set();
  const logs = [];
  const h = new ModuleHost(() => ({
    logger: { info: (event) => logs.push(event) },
    events: {
      subscribe: (_event, listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  }));
  h.register(presence);
  await h.enable("pet-presence");
  assert.equal(listeners.size, 1);
  for (const listener of listeners)
    listener({ mode: "bubble", text: "你好", active: true });
  assert.ok(logs.includes("state:bubble"));
  assert.deepEqual(presence.mapPetState({ active: true, mode: "unknown" }), {
    mode: "idle",
    text: "",
    active: true,
  });
  await h.disable("pet-presence");
  assert.equal(listeners.size, 0);
});
