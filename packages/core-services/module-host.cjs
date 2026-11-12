const permissions = [
  "settings.read",
  "policy.check",
  "actions.submit",
  "events.subscribe",
  "storage",
];
const { modes } = require("./presence-cycle.cjs");
class ModuleHost {
  constructor(context, { timeoutMs = 3000 } = {}) {
    this.context = context;
    this.timeoutMs = timeoutMs;
    this.modules = new Map();
    this.queue = Promise.resolve();
  }
  register(m) {
    if (
      !m ||
      typeof m.id !== "string" ||
      !/^[a-z0-9][a-z0-9-]*$/.test(m.id) ||
      this.modules.has(m.id)
    )
      throw Error("模块 ID 无效或重复");
    if (m.apiVersion !== 1) throw Error("模块接口版本不兼容");
    if (typeof m.start !== "function") throw Error("模块缺少 start 入口");
    for (const key of ["requires", "capabilities", "permissions"]) {
      if (
        m[key] !== undefined &&
        (!Array.isArray(m[key]) ||
          m[key].some((v) => typeof v !== "string" || !v) ||
          new Set(m[key]).size !== m[key].length)
      )
        throw Error("模块清单无效");
    }
    if (m.permissions?.some((p) => !permissions.includes(p)))
      throw Error("未知模块权限");
    this.modules.set(m.id, {
      module: {
        ...m,
        requires: [...(m.requires || [])],
        capabilities: [...(m.capabilities || [])],
        permissions: [
          ...(m.permissions ?? permissions.filter((p) => p !== "storage")),
        ],
      },
      status: "stopped",
      error: null,
      cleanup: null,
      scope: null,
      pending: false,
      poisoned: false,
    });
  }
  validate() {
    const done = new Set(),
      visiting = new Set(),
      order = [];
    const visit = (id) => {
      if (visiting.has(id)) throw Error("模块依赖循环");
      if (done.has(id)) return;
      const x = this.modules.get(id);
      if (!x) throw Error("模块依赖缺失: " + id);
      visiting.add(id);
      x.module.requires.forEach(visit);
      visiting.delete(id);
      done.add(id);
      order.push(id);
    };
    this.modules.forEach((_, id) => visit(id));
    return order;
  }
  list() {
    return [...this.modules.values()].map(({ module: m, status, error }) => ({
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description,
      requires: [...m.requires],
      capabilities: [...m.capabilities],
      permissions: [...m.permissions],
      status,
      error,
    }));
  }
  // 同步纯决策入口。返回候选不代表已获得执行许可；提交时必须再次复核。
  evaluate(id, input) {
    const nothing = () => ({ action: "nothing", confidence: 1 });
    const x = this.modules.get(id);
    if (
      !x ||
      x.status !== "running" ||
      x.scope?.ctx.signal.aborted ||
      typeof x.module.decide !== "function"
    )
      return nothing();
    try {
      const result = x.module.decide(structuredClone(input));
      if (result && typeof result.then === "function") {
        Promise.resolve(result).catch(() => {});
        return nothing();
      }
      if (
        !result ||
        (result.mode !== undefined &&
          (result.action !== "idle_animation" ||
            !modes.includes(result.mode))) ||
        ![
          "nothing",
          "idle_animation",
          "soft_nudge",
          "break_reminder",
          "ask_to_listen",
          "giveback_hint",
        ].includes(result.action) ||
        !Number.isFinite(result.confidence) ||
        result.confidence < 0.7 ||
        result.confidence > 1 ||
        (result.text !== undefined &&
          (typeof result.text !== "string" || result.text.length > 120))
      )
        return nothing();
      return {
        action: result.action,
        confidence: result.confidence,
        ...(result.mode === undefined ? {} : { mode: result.mode }),
        ...(result.text === undefined ? {} : { text: result.text }),
      };
    } catch {
      return nothing();
    }
  }
  enqueue(fn) {
    const task = this.queue.then(fn);
    this.queue = task.catch(() => {});
    return task;
  }
  async bounded(task) {
    let timer;
    try {
      return await Promise.race([
        task,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error("模块生命周期超时")),
            this.timeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  scope(x) {
    const controller = new AbortController(),
      disposers = new Set();
    const base = this.context(x.module.id),
      ctx = { apiVersion: 1, signal: controller.signal, logger: base.logger };
    for (const [group, permission] of Object.entries({
      settings: "settings.read",
      policy: "policy.check",
      actions: "actions.submit",
      events: "events.subscribe",
      storage: "storage",
    })) {
      if (!base[group]) continue;
      ctx[group] = {};
      for (const [method, fn] of Object.entries(base[group]))
        ctx[group][method] = (...args) => {
          if (controller.signal.aborted) throw Error("模块上下文已失效");
          if (!x.module.permissions.includes(permission))
            throw Error("模块权限未声明: " + permission);
          if (group === "events") {
            const listener = args[1];
            args[1] = (payload) => {
              if (!controller.signal.aborted)
                return listener(structuredClone(payload));
            };
          }
          const result = fn(...args);
          if (group !== "events") return result;
          let active = true;
          const off = () => {
            if (active) {
              active = false;
              disposers.delete(off);
              result();
            }
          };
          disposers.add(off);
          return off;
        };
      Object.freeze(ctx[group]);
    }
    return {
      ctx: Object.freeze(ctx),
      revoke() {
        controller.abort();
        for (const off of disposers) {
          try {
            off();
          } catch {}
        }
      },
    };
  }
  enable(id) {
    return this.enqueue(() => this.startOne(id));
  }
  async startOne(id) {
    const x = this.modules.get(id);
    if (!x) throw Error("未知模块");
    if (x.status === "running") return;
    if (x.pending || x.poisoned) return;
    try {
      for (const dep of x.module.requires)
        if (this.modules.get(dep)?.status !== "running")
          throw Error("模块依赖未运行: " + dep);
      x.status = "starting";
      x.scope = this.scope(x);
      x.pending = true;
      const task = Promise.resolve().then(() => x.module.start(x.scope.ctx));
      task.then(
        (cleanup) => {
          x.pending = false;
          if (x.scope.ctx.signal.aborted && typeof cleanup === "function")
            Promise.resolve()
              .then(cleanup)
              .catch(() => {});
        },
        () => {
          x.pending = false;
        },
      );
      const cleanup = await this.bounded(task);
      if (cleanup !== undefined && typeof cleanup !== "function")
        throw Error("start 必须返回清理函数或 undefined");
      x.cleanup = cleanup;
      x.status = "running";
      x.error = null;
    } catch (e) {
      // 启动超时后未知业务可能仍在执行，不能在同一进程重入。
      if (x.pending) x.poisoned = true;
      x.scope?.revoke();
      x.status = "error";
      x.error = String(e.message);
    }
  }
  startAll(disabled = []) {
    return this.enqueue(async () => {
      for (const id of this.validate())
        if (!disabled.includes(id)) await this.startOne(id);
    });
  }
  disable(id) {
    return this.enqueue(() => this.stopOne(id));
  }
  async stopOne(id) {
    const x = this.modules.get(id);
    if (!x) throw Error("未知模块");
    if (
      [...this.modules.values()].some(
        (v) => v.status === "running" && v.module.requires.includes(id),
      )
    )
      throw Error("仍有运行模块依赖此模块");
    x.scope?.revoke();
    try {
      const cleanup = x.cleanup;
      x.cleanup = null;
      if (cleanup) {
        x.poisoned = true;
        await this.bounded(Promise.resolve().then(cleanup));
        x.poisoned = false;
      }
      x.status = "stopped";
      x.error = null;
    } catch (e) {
      x.status = "error";
      x.error = String(e.message);
    }
  }
  stopAll() {
    return this.enqueue(async () => {
      for (const id of this.validate().reverse()) await this.stopOne(id);
    });
  }
}
module.exports = { ModuleHost };
