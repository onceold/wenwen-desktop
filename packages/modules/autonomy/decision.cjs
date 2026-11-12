function decide(input) {
  const nothing = { action: "nothing", confidence: 1 };
  if (
    !input ||
    input.proactiveEnabled !== true ||
    input.policyAllowed !== true ||
    input.contextReliable !== true ||
    input.risk !== false ||
    !Number.isFinite(input.idleSeconds) ||
    input.idleSeconds < 180 ||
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
