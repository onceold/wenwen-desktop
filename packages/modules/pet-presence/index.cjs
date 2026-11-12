module.exports = {
  id: "pet-presence",
  name: "桌宠在场",
  description: "低频呼吸与待机状态，离线可用。",
  version: "0.1.0",
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: ["pet.presence"],
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
