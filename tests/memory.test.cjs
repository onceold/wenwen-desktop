const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const {
  MemoryStore,
  stateOf,
} = require("../packages/core-services/memory.cjs");
const { DatabaseSync } = require("node:sqlite");
const base = {
  content: "提醒简短",
  level: "语义",
  reason: "用户确认",
  expires: null,
  pinned: true,
  allowed: false,
};
function setup(t) {
  const dir = fs.mkdtempSync(path.resolve(".cache", "memory-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("memory persistence, consent, expiry, revisions and deletion after import", (t) => {
  const dir = setup(t);
  let store = new MemoryStore(dir);
  store.save(base, "聊天确认");
  store.db.close();
  store = new MemoryStore(dir);
  const [row] = store.list();
  assert.equal(row.source, "聊天确认");
  assert.deepEqual(store.context("提醒"), []);
  store.save(
    { ...row, pinned: true, allowed: true, expires: 1000 },
    "手动新增",
    500,
  );
  assert.throws(() =>
    store.save({ ...row, pinned: false, allowed: false }, "手动新增"),
  );
  assert.deepEqual(store.context("提醒", 999), [base.content]);
  assert.deepEqual(store.context("提醒", 1000), []);
  store.db.close();
  const file = path.join(dir, "memory.sqlite"),
    backup = path.join(dir, "old.sqlite");
  fs.copyFileSync(file, backup);
  store = new MemoryStore(dir);
  store.remove(row.id);
  store.importFile(backup);
  assert.equal(store.list().length, 0);
  store.db.close();
  const imported = new MemoryStore(path.join(dir, "new"));
  imported.importFile(backup);
  assert.equal(imported.list()[0].allowed, 0);
  imported.db.close();
});
test("unknown format and corrupt files preserve original; partial import rolls back", (t) => {
  const dir = setup(t),
    file = path.join(dir, "memory.sqlite");
  fs.writeFileSync(file, "broken");
  assert.throws(() => new MemoryStore(dir));
  assert.equal(fs.readFileSync(file, "utf8"), "broken");
  fs.unlinkSync(file);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA user_version=99");
  db.close();
  const bytes = fs.readFileSync(file);
  assert.throws(() => new MemoryStore(dir));
  assert.deepEqual(fs.readFileSync(file), bytes);
  const src = new MemoryStore(path.join(dir, "src"));
  src.save(base, "手动新增");
  src.save(base, "");
  src.db.close();
  const dst = new MemoryStore(path.join(dir, "dst"));
  assert.throws(() => dst.importFile(path.join(dir, "src", "memory.sqlite")));
  assert.deepEqual(dst.list(), []);
  dst.db.close();
});
test("work memory decays while pinned memory still expires", () => {
  const row = { level: "工作", updated: 0, expires: null, pinned: 0 };
  assert.equal(stateOf(row, 7 * 86400000), "模糊");
  assert.equal(stateOf(row, 14 * 86400000), "休眠");
  assert.equal(stateOf({ ...row, pinned: 1, expires: 5 }, 5), "休眠");
});
test("portable migration preserves deletions in either import order and across restarts", (t) => {
  const dir = setup(t),
    current = path.join(dir, "memory.sqlite"),
    backup = path.join(dir, "before.sqlite");
  const source = new MemoryStore(dir);
  source.save({ ...base, allowed: true }, "聊天确认");
  const id = source.list()[0].id;
  source.save({ ...base, content: "保留这条" }, "手动新增");
  source.db.close();
  fs.copyFileSync(current, backup);
  const edited = new MemoryStore(dir);
  edited.remove(id);
  edited.db.close();
  for (const [index, order] of [
    [current, backup],
    [backup, current],
  ].entries()) {
    const target = path.join(dir, "target" + index);
    for (const file of [...order, backup]) {
      const store = new MemoryStore(target);
      try {
        store.importFile(file);
      } finally {
        store.db.close();
      }
    }
    const reopened = new MemoryStore(target);
    try {
      assert.deepEqual(
        reopened.list().map((r) => r.content),
        ["保留这条"],
      );
      assert.deepEqual(reopened.context("提醒"), []);
    } finally {
      reopened.db.close();
    }
  }
});
