const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  moduleStorage,
} = require("../packages/core-services/module-storage.cjs");
test("模块存储隔离、重启保存、删除、非法输入和容量限制", () => {
  const dir = fs.mkdtempSync(path.join(__dirname, "../.cache/module-store-"));
  try {
    const a = moduleStorage(dir, "a"),
      b = moduleStorage(dir, "b");
    a.set("schema", { version: 1 });
    assert.deepEqual(moduleStorage(dir, "a").get("schema"), { version: 1 });
    assert.equal(b.get("schema"), undefined);
    assert.throws(() => a.set("../escape", 1));
    assert.throws(() => a.set("bad", undefined));
    assert.throws(() => a.set("large", "x".repeat(270000)));
    assert.deepEqual(a.get("schema"), { version: 1 });
    a.set("__proto__", { safe: true });
    assert.deepEqual(a.get("__proto__"), { safe: true });
    a.delete("schema");
    assert.equal(a.get("schema"), undefined);
    fs.writeFileSync(path.join(dir, "modules/a.json"), "broken");
    assert.throws(() => a.get("schema"));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("依赖失败不会启动下游，清理挂起不阻止其他模块退出", async () => {
  const { ModuleHost } = require("../packages/core-services/index.cjs");
  let ran = false,
    stopped = false;
  const h = new ModuleHost(() => ({}), { timeoutMs: 15 });
  const m = (id, more) => ({ id, apiVersion: 1, start() {}, ...more });
  h.register(
    m("broken", {
      start() {
        throw Error("failed");
      },
    }),
  );
  h.register(
    m("child", {
      requires: ["broken"],
      start() {
        ran = true;
      },
    }),
  );
  h.register(
    m("ok", {
      start() {
        return () => {
          stopped = true;
        };
      },
    }),
  );
  h.register(
    m("hung", {
      start() {
        return () => new Promise(() => {});
      },
    }),
  );
  await h.startAll();
  assert.equal(ran, false);
  await h.stopAll();
  assert.equal(stopped, true);
  assert.equal(h.list().find((x) => x.id === "hung").status, "error");
  await h.enable("hung");
  assert.equal(h.list().find((x) => x.id === "hung").status, "error");
});
