const { modes } = require("../../core-services/presence-cycle.cjs");

function mapPetState(state) {
  if (!state || typeof state !== "object")
    return { mode: "idle", text: "", active: false };
  const active = state.active === true;
  const mode =
    active && (state.mode === "bubble" || modes.includes(state.mode))
      ? state.mode
      : "idle";
  return {
    mode,
    text: active && typeof state.text === "string" ? state.text : "",
    active,
  };
}

module.exports = {
  id: "pet-presence",
  name: "桌宠在场",
  description: "蓝白小狐问问，透明桌面形象与限时气泡，支持减少动态效果。",
  version: "0.4.0",
  apiVersion: 1,
  permissions: ["events.subscribe"],
  requires: [],
  capabilities: ["pet.presence"],
  mapPetState,
  start(ctx) {
    ctx.logger.info("started");
    const off = ctx.events.subscribe("pet.changed", (state) => {
      const next = mapPetState(state);
      ctx.logger.info(`state:${next.active ? next.mode : "inactive"}`);
    });
    return () => {
      off();
      ctx.logger.info("stopped");
    };
  },
};
