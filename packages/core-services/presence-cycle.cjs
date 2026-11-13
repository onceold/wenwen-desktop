const modes = Object.freeze([
  "idle",
  "blink",
  "gaze",
  "sway",
  "stretch",
  "hop",
  "rest",
  "run",
  "crawl",
  "scratch",
  "hug-icon",
  "nibble-icon",
]);
class PresenceCycle {
  constructor(evaluate) {
    this.evaluate = evaluate;
    this.reset();
  }
  reset() {
    this.mode = "idle";
    this.nextAt = 0;
    this.lastAt = 0;
    this.manual = false;
  }
  choose(mode, now) {
    if (mode === "auto") {
      this.reset();
      return;
    }
    if (!modes.includes(mode)) throw Error("未知桌宠动作");
    this.mode = mode;
    this.manual = true;
    this.lastAt = now;
  }
  tick({ visible, enabled, now, idleSeconds, hour }) {
    if (!visible || !enabled || !Number.isFinite(now)) {
      this.reset();
      return "idle";
    }
    if (now < this.lastAt) this.reset();
    this.lastAt = now;
    if (this.manual) return this.mode;
    if (now >= this.nextAt) {
      let candidate;
      try {
        candidate = this.evaluate({
          purpose: "presence",
          idleSeconds,
          hour,
          sample: Math.random(),
        });
      } catch {}
      this.mode =
        candidate?.action === "idle_animation" && modes.includes(candidate.mode)
          ? candidate.mode
          : "idle";
      this.nextAt =
        now +
        (this.mode === "rest"
          ? 30000
          : this.mode === "run"
            ? 4000
            : ["crawl", "scratch"].includes(this.mode)
              ? 6000
              : 8000);
    }
    return this.mode;
  }
}
module.exports = { PresenceCycle, modes };
