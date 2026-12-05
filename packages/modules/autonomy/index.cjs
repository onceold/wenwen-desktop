const { decide } = require("./decision.cjs");
module.exports = {
  id: "autonomy",
  name: "自主行动",
  description:
    "离线自由表现：眨眼、张望、摇摆、伸展、小跳、跑动、爬行、挠头和休息；为主动互动提供时机判断。",
  version: "0.5.0",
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
