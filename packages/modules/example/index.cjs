// 协作者复制此目录，以不同 id 注册到 registry.cjs。禁止直接依赖主体内部文件。
module.exports = {
  id: "example",
  name: "模块接入示例",
  description: "订阅设置事件，演示注册、日志与退出清理。",
  version: "0.1.0",
  apiVersion: 1,
  permissions: ["events.subscribe", "storage"],
  requires: [],
  capabilities: ["example.lifecycle"],
  start(ctx) {
    ctx.storage.set("starts", (ctx.storage.get("starts") || 0) + 1);
    ctx.logger.info("started");
    const unsubscribe = ctx.events.subscribe("settings.changed", () =>
      ctx.logger.info("settings-changed"),
    );
    return () => {
      unsubscribe();
      ctx.logger.info("stopped");
    };
  },
};
