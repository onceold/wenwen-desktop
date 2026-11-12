const { decide } = require("./decision.cjs");
module.exports = {
  id: "autonomy",
  name: "自主行动",
  description: "离线确定性候选决策，默认沉默；自动触发待规则调度接入。",
  version: "0.1.0",
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: ["autonomy.decide"],
  decide,
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
