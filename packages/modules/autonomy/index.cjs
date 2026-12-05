const { decide } = require("./decision.cjs");
module.exports = {
  id: "autonomy",
  name: "自主行动",
  description:
    "在耳旁菜单选「AI 自主」，由当前模型安排日常动作，最短间隔 90 秒。选择其他动作可停止 AI 调度，手动动作可离线使用。",
  version: "0.6.0",
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: ["autonomy.decide", "autonomy.presence-candidate"],
  decide,
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
