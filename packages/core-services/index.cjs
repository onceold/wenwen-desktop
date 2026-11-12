const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const defaults = Object.freeze({
  proactiveEnabled: false,
  dailyLimit: 4,
  minIntervalMinutes: 90,
  quietStart: 0,
  quietEnd: 7,
  silentDay: "",
});
const actions = [
  "nothing",
  "idle_animation",
  "soft_nudge",
  "break_reminder",
  "ask_to_listen",
  "giveback_hint",
];
function dayOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function validateSettings(p) {
  if (!p || typeof p !== "object" || Array.isArray(p))
    throw Error("设置格式错误");
  for (const [k, v] of Object.entries(p)) {
    if (!Object.hasOwn(defaults, k)) throw Error("未知设置字段");
    if (k === "proactiveEnabled" && typeof v !== "boolean")
      throw Error("开关应为布尔值");
    if (
      k === "silentDay" &&
      !(typeof v === "string" && (v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v)))
    )
      throw Error("日期格式错误");
    const ranges = {
      dailyLimit: [0, 4],
      minIntervalMinutes: [90, 1440],
      quietStart: [0, 23],
      quietEnd: [0, 23],
    };
    if (
      ranges[k] &&
      (!Number.isInteger(v) || v < ranges[k][0] || v > ranges[k][1])
    )
      throw Error("设置超出允许范围");
  }
}
class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "state.json");
    this.state = {
      schemaVersion: 1,
      settings: { ...defaults },
      usage: { day: "", count: 0, lastAt: 0, ignored: 0 },
      disabledModules: [],
    };
    if (fs.existsSync(this.file)) {
      const s = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (s.schemaVersion !== 1) throw Error("数据版本不兼容");
      validateSettings(s.settings);
      if (
        !s.usage ||
        typeof s.usage.day !== "string" ||
        !["count", "lastAt", "ignored"].every(
          (k) => Number.isFinite(s.usage[k]) && s.usage[k] >= 0,
        ) ||
        !Array.isArray(s.disabledModules) ||
        !s.disabledModules.every((x) => typeof x === "string")
      )
        throw Error("数据损坏");
      this.state = { ...s, settings: { ...defaults, ...s.settings } };
    }
  }
  save() {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }
  updateSettings(p) {
    validateSettings(p);
    const old = this.state.settings;
    this.state.settings = { ...old, ...p };
    try {
      this.save();
    } catch (e) {
      this.state.settings = old;
      throw e;
    }
    return this.state.settings;
  }
  audit(event, details = {}) {
    const f = path.join(this.dir, "audit.jsonl");
    if (fs.existsSync(f) && fs.statSync(f).size > 1024 * 1024)
      fs.renameSync(f, f + ".previous");
    fs.appendFileSync(
      f,
      JSON.stringify({ at: new Date().toISOString(), event, ...details }) +
        "\n",
    );
  }
}
function checkAction(state, candidate, now = new Date()) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!candidate || !actions.includes(candidate.action))
    return deny("动作不在白名单");
  if (["nothing", "idle_animation"].includes(candidate.action))
    return { allowed: true, reason: "不打扰的在场动作" };
  const s = state.settings,
    u =
      state.usage.day === dayOf(now)
        ? state.usage
        : { count: 0, lastAt: state.usage.lastAt, ignored: 0 };
  if (!s.proactiveEnabled) return deny("主动开口已关闭");
  if (s.silentDay === dayOf(now)) return deny("今天保持安静");
  const h = now.getHours(),
    quiet =
      s.quietStart === s.quietEnd
        ? true
        : s.quietStart < s.quietEnd
          ? h >= s.quietStart && h < s.quietEnd
          : h >= s.quietStart || h < s.quietEnd;
  if (quiet) return deny("当前处于静默时段");
  if (u.count >= s.dailyLimit) return deny("今日预算已用完");
  if (u.ignored >= 2) return deny("连续忽略两次，今天停止邀请");
  if (now.getTime() - u.lastAt < s.minIntervalMinutes * 60000)
    return deny("距上次打扰不足最小间隔");
  if (
    !Number.isFinite(candidate.confidence) ||
    candidate.confidence < 0.7 ||
    candidate.confidence > 1
  )
    return deny("置信度不足或无效");
  return { allowed: true, reason: "硬规则检查通过" };
}
class ModuleHost {
  constructor(context) {
    this.context = context;
    this.modules = new Map();
  }
  register(m) {
    if (
      !m ||
      typeof m.id !== "string" ||
      !/^[-a-z0-9]+$/.test(m.id) ||
      this.modules.has(m.id)
    )
      throw Error("模块 ID 无效或重复");
    if (m.apiVersion !== 1) throw Error("模块接口版本不兼容");
    if (typeof m.start !== "function") throw Error("模块缺少 start 入口");
    this.modules.set(m.id, {
      module: m,
      status: "stopped",
      cleanup: null,
      error: null,
    });
  }
  list() {
    return [...this.modules.values()].map(({ module: m, status, error }) => ({
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description,
      status,
      error,
    }));
  }
  async enable(id) {
    const x = this.modules.get(id);
    if (!x) throw Error("未知模块");
    if (x.status === "running") return;
    try {
      x.cleanup = await x.module.start(this.context(id));
      x.status = "running";
      x.error = null;
    } catch (e) {
      x.status = "error";
      x.error = String(e.message);
    }
  }
  async disable(id) {
    const x = this.modules.get(id);
    if (!x) throw Error("未知模块");
    try {
      if (x.cleanup) await x.cleanup();
      x.status = "stopped";
      x.error = null;
    } catch (e) {
      x.status = "error";
      x.error = String(e.message);
    } finally {
      x.cleanup = null;
    }
  }
  async stopAll() {
    for (const id of this.modules.keys()) await this.disable(id);
  }
}
module.exports = {
  Store,
  ModuleHost,
  checkAction,
  defaults,
  dayOf,
  EventEmitter,
};
