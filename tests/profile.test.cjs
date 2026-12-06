const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { migrateProfile } = require("../apps/desktop/profile.cjs");
const { Store } = require("../packages/core-services/index.cjs");
const { MemoryStore } = require("../packages/core-services/memory.cjs");

function setup(t) {
  const root = fs.mkdtempSync(path.join(__dirname, "../.cache/profile-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "旧便携版", "runtime");
  fs.mkdirSync(source, { recursive: true });
  const dest = path.join(root, "本地资料", "runtime");
  return { source, dest };
}
test("复制旧设置、静默、记忆与密钥元数据，重复导入保留两端", (t) => {
  const { source, dest } = setup(t);
  const store = new Store(source);
  store.updateSettings({
    quietStart: 20,
    quietEnd: 8,
    silentDay: "2026-12-06",
  });
  fs.writeFileSync(path.join(source, "install-id"), "fixture");
  fs.mkdirSync(path.join(source, "session"));
  fs.writeFileSync(
    path.join(source, "session", "Local State"),
    '{"os_crypt":{}}',
  );
  fs.writeFileSync(path.join(source, "audit.jsonl"), "fixture");
  fs.mkdirSync(path.join(source, "modules"));
  fs.writeFileSync(path.join(source, "modules", "example.json"), '{"count":1}');
  const memory = new MemoryStore(path.join(source, "memory"));
  memory.save(
    {
      content: "薄荷",
      reason: "测试",
      level: "工作",
      allowed: false,
      pinned: true,
      expires: null,
    },
    "测试",
  );
  const rows = memory.list();
  memory.db.close();
  migrateProfile(source, dest);
  assert.deepEqual(new Store(dest).state, store.state);
  const copy = new MemoryStore(path.join(dest, "memory"));
  try {
    assert.deepEqual(copy.list(), rows);
  } finally {
    copy.db.close();
  }
  for (const name of [
    "state.json",
    "install-id",
    "session/Local State",
    "modules/example.json",
  ])
    assert.deepEqual(
      fs.readFileSync(path.join(source, name)),
      fs.readFileSync(path.join(dest, name)),
    );
  assert.equal(fs.existsSync(path.join(dest, "audit.jsonl")), false);
  assert.throws(() => migrateProfile(source, dest), /已有资料/);
});
test("损坏的资料导入失败后可重试，不留下半成品", (t) => {
  const { source, dest } = setup(t);
  fs.writeFileSync(path.join(source, "state.json"), "{");
  assert.throws(() => migrateProfile(source, dest));
  assert.deepEqual(fs.readdirSync(path.dirname(dest)), []);
  assert.equal(fs.readFileSync(path.join(source, "state.json"), "utf8"), "{");
  fs.unlinkSync(path.join(source, "state.json"));
  fs.writeFileSync(path.join(source, "install-id"), "fixture");
  migrateProfile(source, dest);
  assert.equal(
    fs.readFileSync(path.join(dest, "install-id"), "utf8"),
    "fixture",
  );
});
