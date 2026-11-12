module.exports = {
  id: "pet-presence",
  name: "桌宠在场",
  description: "蓝白小狐问问，透明桌面形象与限时气泡，支持减少动态效果。",
  version: "0.3.0",
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: ["pet.presence"],
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
