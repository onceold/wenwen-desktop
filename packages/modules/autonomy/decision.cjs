function decide(input) {
  const nothing = { action: "nothing", confidence: 1 };
  if (input?.purpose === "presence") {
    if (
      !Number.isFinite(input.sample) ||
      input.sample < 0 ||
      input.sample >= 1 ||
      !Number.isFinite(input.idleSeconds) ||
      input.idleSeconds < 0 ||
      !Number.isInteger(input.hour) ||
      input.hour < 0 ||
      input.hour > 23
    )
      return nothing;
    const mode =
      input.idleSeconds >= 900 || input.hour < 7
        ? "rest"
        : input.sample < 0.35
          ? "idle"
          : input.sample < 0.5
            ? "blink"
            : input.sample < 0.68
              ? "gaze"
              : input.sample < 0.82
                ? "sway"
                : input.sample < 0.94
                  ? "stretch"
                  : "hop";
    return { action: "idle_animation", confidence: 1, mode };
  }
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
