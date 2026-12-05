const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const defaults = Object.freeze({
  proactiveEnabled: false,
  dailyLimit: 10,
  minIntervalMinutes: 5,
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
      dailyLimit: [0, 24],
      minIntervalMinutes: [2, 1440],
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
      followupDay: "",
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
      if (
        s.followupDay !== undefined &&
        (typeof s.followupDay !== "string" ||
          !/^(?:\d{4}-\d{2}-\d{2})?$/.test(s.followupDay))
      )
        throw Error("回访日期损坏");
      this.state = {
        ...this.state,
        ...s,
        settings: { ...defaults, ...s.settings },
      };
    }
  }
  save() {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }
  persist(changes) {
    const old = this.state;
    this.state = { ...old, ...changes };
    try {
      this.save();
    } catch (e) {
      this.state = old;
      throw e;
    }
  }
  updateSettings(p) {
    validateSettings(p);
    const settings = { ...this.state.settings, ...p };
    const cancel =
      !settings.proactiveEnabled ||
      settings.silentDay === this.state.followupDay;
    this.persist({ settings, ...(cancel ? { followupDay: "" } : {}) });
    return settings;
  }
  scheduleFollowup(now = new Date()) {
    if (!this.state.settings.proactiveEnabled)
      throw Error("请先在工作台开启主动开口");
    const next = new Date(now);
    next.setDate(next.getDate() + 1);
    const day = dayOf(next);
    if (this.state.settings.silentDay === day)
      throw Error("约定日期已设为静默");
    if (this.state.followupDay !== day) this.persist({ followupDay: day });
  }
  cancelFollowup() {
    if (this.state.followupDay) this.persist({ followupDay: "" });
  }
  expireFollowup(now) {
    if (this.state.followupDay && this.state.followupDay < dayOf(now))
      this.cancelFollowup();
  }
  recordInterruption(now, followup = false) {
    const day = dayOf(now);
    if (followup && this.state.followupDay !== day) return false;
    const previous = this.state.usage;
    this.persist({
      usage: {
        day,
        count: (previous.day === day ? previous.count : 0) + 1,
        lastAt: now.getTime(),
        ignored: previous.day === day ? previous.ignored : 0,
      },
      ...(followup ? { followupDay: "" } : {}),
    });
    return true;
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
function inQuietHours(s, now = new Date()) {
  const hour = now.getHours();
  return s.quietStart < s.quietEnd
    ? hour >= s.quietStart && hour < s.quietEnd
    : hour >= s.quietStart || hour < s.quietEnd;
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
  if (inQuietHours(s, now)) return deny("当前处于静默时段");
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
const { ModuleHost } = require("./module-host.cjs");
module.exports = {
  Store,
  ModuleHost,
  checkAction,
  defaults,
  inQuietHours,
  dayOf,
  EventEmitter,
};
