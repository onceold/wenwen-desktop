const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  Store,
  checkAction,
  ModuleHost,
  defaults,
} = require("../packages/core-services/index.cjs");
const date = new Date(2026, 10, 12, 12);
const base = () => ({
  settings: { ...defaults, proactiveEnabled: true },
  usage: { day: "2026-11-12", count: 0, lastAt: 0, ignored: 0 },
});
test("默认沉默，静默时段、预算、间隔、低置信度均阻断", () => {
  const s = base();
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 0.9 }, date).allowed,
    true,
  );
  for (const [key, value] of [
    ["proactiveEnabled", false],
    ["dailyLimit", 0],
  ]) {
    const x = base();
    x.settings[key] = value;
    assert.equal(
      checkAction(x, { action: "soft_nudge", confidence: 0.9 }, date).allowed,
      false,
    );
  }
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 0.2 }, date).allowed,
    false,
  );
  assert.equal(
    checkAction(
      s,
      { action: "soft_nudge", confidence: 0.9 },
      new Date(2026, 10, 12, 3),
    ).allowed,
    false,
  );
  s.usage.lastAt = date.getTime() - 1000;
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 0.9 }, date).allowed,
    false,
  );
  s.usage.lastAt = 0;
  s.usage.ignored = 2;
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 0.9 }, date).allowed,
    false,
  );
  assert.equal(
    checkAction(s, { action: "execute_shell", confidence: 1 }, date).allowed,
    false,
  );
});
test("今日静默和跨日预算", () => {
  const s = base();
  s.settings.silentDay = "2026-11-12";
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 1 }, date).allowed,
    false,
  );
  s.settings.silentDay = "";
  s.usage = { day: "2026-11-11", count: 99, lastAt: 0, ignored: 9 };
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 1 }, date).allowed,
    true,
  );
});
test("设置跨实例保存；非法字段及损坏数据失败关闭", () => {
  const dir = fs.mkdtempSync(path.join(__dirname, "../.cache/store-test-"));
  try {
    const s = new Store(dir);
    assert.equal(s.state.settings.proactiveEnabled, false);
    s.updateSettings({ dailyLimit: 3 });
    assert.equal(new Store(dir).state.settings.dailyLimit, 3);
    assert.throws(() => s.updateSettings({ dailyLimit: 200 }));
    assert.throws(() => s.updateSettings({ unexpected: true }));
    fs.writeFileSync(path.join(dir, "state.json"), "bad");
    assert.throws(() => new Store(dir));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("模块重复、版本不匹配、异常隔离、退出清理", async () => {
  const host = new ModuleHost(() => ({}));
  let stopped = 0;
  host.register({
    id: "good",
    name: "正常",
    version: "0.1.0",
    apiVersion: 1,
    start() {
      return () => stopped++;
    },
  });
  assert.throws(() => host.register({ id: "good", apiVersion: 1 }));
  assert.throws(() => host.register({ id: "bad-version", apiVersion: 2 }));
  host.register({
    id: "broken",
    name: "故障",
    version: "0.1.0",
    apiVersion: 1,
    start() {
      throw Error("broken");
    },
  });
  await host.enable("good");
  await host.enable("broken");
  assert.equal(host.list().find((x) => x.id === "broken").status, "error");
  assert.equal(host.list()[0].status, "running");
  await host.stopAll();
  assert.equal(stopped, 1);
});

test("跨夜静默与时钟回拨保守阻断，继承字段不可写入设置", () => {
  const s = base();
  s.settings.quietStart = 22;
  s.settings.quietEnd = 7;
  for (const h of [22, 23, 0, 6])
    assert.equal(
      checkAction(
        s,
        { action: "soft_nudge", confidence: 1 },
        new Date(2026, 10, 12, h),
      ).allowed,
      false,
    );
  assert.equal(
    checkAction(
      s,
      { action: "soft_nudge", confidence: 1 },
      new Date(2026, 10, 12, 7),
    ).allowed,
    true,
  );
  s.usage.lastAt = date.getTime() + 60000;
  assert.equal(
    checkAction(s, { action: "soft_nudge", confidence: 1 }, date).allowed,
    false,
  );
  const dir = fs.mkdtempSync(path.join(__dirname, "../.cache/store-test-"));
  try {
    const store = new Store(dir);
    assert.throws(() => store.updateSettings(JSON.parse('{"__proto__":1}')));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
