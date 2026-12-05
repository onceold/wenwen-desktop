// A slot includes the gesture and the quiet time that follows it.
const gestureMs = Object.freeze({
  blink: 1000,
  gaze: 3000,
  sway: 2000,
  stretch: 3000,
  hop: 1500,
  run: 4000,
  crawl: 4000,
  scratch: 3000,
});
const autoModes = Object.freeze(["idle", "rest", ...Object.keys(gestureMs)]);
const modes = Object.freeze([...autoModes, "hug-icon", "nibble-icon"]);
const minSeconds = 90;
const maxSeconds = 300;
function parsePlan(answer) {
  const { steps } = JSON.parse(
    answer.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"),
  );
  if (!Array.isArray(steps) || !steps.length || steps.length > 12)
    throw Error("动作安排无效");
  return steps.map(({ mode, seconds }) => {
    if (
      !autoModes.includes(mode) ||
      !Number.isInteger(seconds) ||
      seconds < minSeconds ||
      seconds > maxSeconds
    )
      throw Error("动作或间隔无效");
    return { mode, seconds };
  });
}
class PresenceCycle {
  constructor(evaluate) {
    this.evaluate = evaluate;
    this.lastAt = 0;
    this.nextAt = 0;
    this.reset();
    this.forget();
  }
  reset() {
    this.mode = "idle";
    this.manual = false;
    this.endAt = 0;
  }
  forget() {
    this.steps = [];
    this.index = 0;
    if (!this.manual) this.reset();
  }
  load(answer) {
    this.steps = parsePlan(answer);
    this.index = 0;
  }
  choose(mode, now) {
    if (mode === "auto") return this.reset();
    if (!modes.includes(mode)) throw Error("未知桌宠动作");
    this.mode = mode;
    this.manual = true;
    this.lastAt = now;
  }
  pauseAfterPlay(now) {
    this.nextAt = Math.max(this.nextAt, now + minSeconds * 1000);
    this.reset();
  }
  tick({ visible, enabled, ai, blocked, now }) {
    if (!visible || !enabled || !Number.isFinite(now)) {
      this.reset();
      return "idle";
    }
    if (now < this.lastAt) {
      this.nextAt = now + minSeconds * 1000;
      if (!this.manual) this.reset();
    }
    this.lastAt = now;
    if (this.manual) return this.mode;
    if (!ai || !this.steps.length) {
      this.reset();
      return "idle";
    }
    if (this.endAt && now >= this.endAt) this.reset();
    if (!blocked && now >= this.nextAt) {
      const step = this.steps[this.index];
      this.index = (this.index + 1) % this.steps.length;
      this.nextAt = now + step.seconds * 1000;
      let c;
      try {
        c = this.evaluate({ purpose: "presence", mode: step.mode });
      } catch {}
      this.mode =
        c?.action === "idle_animation" && c.mode === step.mode
          ? c.mode
          : "idle";
      this.endAt = gestureMs[this.mode] ? now + gestureMs[this.mode] : 0;
    }
    return this.mode;
  }
}
module.exports = {
  PresenceCycle,
  modes,
  autoModes,
  parsePlan,
  minSeconds,
  maxSeconds,
};
