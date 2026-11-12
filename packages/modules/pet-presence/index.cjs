module.exports = {
  id: "pet-presence",
  name: "桌宠在场",
  description: "待机、伸展、视线与限时气泡，支持减少动态效果，离线可用。",
  version: "0.2.0",
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: ["pet.presence"],
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
