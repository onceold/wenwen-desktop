const { DatabaseSync } = require("node:sqlite");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const levels = ["工作", "情景", "语义", "核心"];
const day = 86400000;
const schema = `CREATE TABLE memories (
  id TEXT PRIMARY KEY, content TEXT NOT NULL, level TEXT NOT NULL,
  source TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL,
  updated INTEGER NOT NULL, expires INTEGER, pinned INTEGER NOT NULL DEFAULT 0,
  allowed INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE forgotten (id TEXT PRIMARY KEY);
  CREATE INDEX context_filter ON memories(allowed,expires);`;

function stateOf(row, now) {
  if (row.expires !== null && row.expires <= now) return "休眠";
  if (row.pinned || row.level === "核心") return "清晰";
  const age = now - row.updated;
  const span = { 工作: 7, 情景: 30, 语义: 180 }[row.level] * day;
  return age >= span * 2 ? "休眠" : age >= span ? "模糊" : "清晰";
}
function checked(value, limit) {
  if (typeof value !== "string" || !value.trim() || value.length > limit)
    throw Error("记忆内容或保存原因无效");
  return value.trim();
}
class MemoryStore {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, "memory.sqlite"));
    try {
      if (this.db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
        throw Error("记忆库损坏");
      const version = this.db.prepare("PRAGMA user_version").get().user_version;
      if (version > 1) throw Error("请使用更新版本打开记忆库");
      if (!version) {
        if (this.db.prepare("SELECT name FROM sqlite_master LIMIT 1").get())
          throw Error("未知记忆库格式");
        this.db.exec("BEGIN;" + schema + "PRAGMA user_version=1; COMMIT");
      }
      this.db.exec("PRAGMA secure_delete=ON");
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  list(now = Date.now()) {
    return this.db
      .prepare("SELECT * FROM memories ORDER BY pinned DESC, updated DESC")
      .all()
      .map((row) => ({ ...row, state: stateOf(row, now) }));
  }
  save(input, source, now = Date.now()) {
    const content = checked(input.content, 500),
      reason = checked(input.reason, 160);
    if (
      !levels.includes(input.level) ||
      typeof input.allowed !== "boolean" ||
      typeof input.pinned !== "boolean" ||
      !(input.expires === null || Number.isSafeInteger(input.expires))
    )
      throw Error("记忆设置无效");
    const values = [
      content,
      input.level,
      reason,
      input.expires,
      Number(input.pinned),
      Number(input.allowed),
      now,
    ];
    if (input.id) {
      const result = this.db
        .prepare(
          "UPDATE memories SET content=?,level=?,reason=?,expires=?,pinned=?,allowed=?,updated=?,revision=revision+1 WHERE id=? AND revision=?",
        )
        .run(...values, input.id, input.revision);
      if (!result.changes) throw Error("记忆已变更，请重新打开");
      return;
    }
    this.db
      .prepare(
        "INSERT INTO memories(content,level,reason,expires,pinned,allowed,updated,id,source,created) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(...values, randomUUID(), source, now);
  }
  remove(id) {
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          "INSERT OR IGNORE INTO forgotten SELECT id FROM memories WHERE id=?",
        )
        .run(id);
      this.db.prepare("DELETE FROM memories WHERE id=?").run(id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  importFile(file) {
    const old = new DatabaseSync(file, { readOnly: true });
    try {
      old.exec("BEGIN");
      if (
        old.prepare("PRAGMA quick_check").get().quick_check !== "ok" ||
        old.prepare("PRAGMA user_version").get().user_version !== 1
      )
        throw Error("无法识别旧记忆库");
      this.db.exec("BEGIN");
      try {
        const rememberDeletion = this.db.prepare(
          "INSERT OR IGNORE INTO forgotten(id) VALUES(?)",
        );
        for (const { id } of old
          .prepare("SELECT id FROM forgotten")
          .iterate()) {
          if (typeof id !== "string" || !id) throw Error("旧删除记录无效");
          rememberDeletion.run(id);
        }
        const removed = this.db
          .prepare(
            "DELETE FROM memories WHERE id IN (SELECT id FROM forgotten)",
          )
          .run().changes;
        const insert = this.db.prepare(
          "INSERT OR IGNORE INTO memories(id,content,level,source,reason,created,updated,expires,pinned,allowed) SELECT ?,?,?,?,?,?,?,?,?,0 WHERE NOT EXISTS(SELECT 1 FROM forgotten WHERE id=?)",
        );
        for (const row of old.prepare("SELECT * FROM memories").iterate()) {
          if (
            !levels.includes(row.level) ||
            !["聊天确认", "手动新增"].includes(row.source) ||
            typeof row.id !== "string" ||
            !Number.isSafeInteger(row.created) ||
            !Number.isSafeInteger(row.updated) ||
            !(row.expires === null || Number.isSafeInteger(row.expires)) ||
            ![0, 1].includes(row.pinned)
          )
            throw Error("旧数据无效");
          insert.run(
            row.id,
            checked(row.content, 500),
            row.level,
            row.source,
            checked(row.reason, 160),
            row.created,
            row.updated,
            row.expires,
            row.pinned,
            row.id,
          );
        }
        old.exec("COMMIT");
        this.db.exec("COMMIT");
        return removed;
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      old.close();
    }
  }
  context(text, now = Date.now()) {
    const tokens = [
      ...new Intl.Segmenter("zh", { granularity: "word" }).segment(text),
    ]
      .filter((t) => t.isWordLike)
      .map((t) => t.segment.toLowerCase());
    return this.db
      .prepare(
        "SELECT * FROM memories WHERE allowed=1 AND (expires IS NULL OR expires>?) ORDER BY pinned DESC, updated DESC",
      )
      .all(now)
      .filter((r) => stateOf(r, now) === "清晰")
      .map((r) => ({
        r,
        score: tokens.filter((t) => r.content.toLowerCase().includes(t)).length,
      }))
      .filter(({ r, score }) => score || r.pinned)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ r }) => r.content);
  }
}
module.exports = { MemoryStore, stateOf };
