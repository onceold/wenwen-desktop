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
    const choices = [
      [0.28, "idle"],
      [0.42, "blink"],
      [0.56, "gaze"],
      [0.68, "sway"],
      [0.78, "stretch"],
      [0.84, "hop"],
      [0.9, "run"],
      [0.95, "crawl"],
      [0.97, "scratch"],
      [0.985, "hug-icon"],
      [1, "nibble-icon"],
    ];
    const mode =
      input.idleSeconds >= 900 || input.hour < 7
        ? "rest"
        : choices.find(([ceiling]) => input.sample < ceiling)[1];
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
