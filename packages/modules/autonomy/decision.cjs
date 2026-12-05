const { autoModes } = require("../../core-services/presence-cycle.cjs");
function decide(input) {
  const nothing = { action: "nothing", confidence: 1 };
  if (input?.purpose === "presence")
    return autoModes.includes(input.mode)
      ? { action: "idle_animation", confidence: 1, mode: input.mode }
      : nothing;
  if (
    !input ||
    input.proactiveEnabled !== true ||
    input.policyAllowed !== true ||
    input.contextReliable !== true ||
    input.risk !== false ||
    !Number.isFinite(input.idleSeconds) ||
    input.idleSeconds < 0 ||
    input.idleSeconds > 900
  )
    return nothing;
  return {
    action: "ask_to_listen",
    confidence: 1,
    text: "要不要停一会儿，给自己一点喘息的时间？",
  };
}
module.exports = { decide };
