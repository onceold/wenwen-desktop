const question = "猜猜我下一步往哪边跑？";

class PlayfulPet {
  constructor() {
    this.round = null;
    this.sequence = 0;
    this.lastGame = 0;
    this.lastOutcome = "尚无互动";
    this.lastCatch = -Infinity;
  }
  start(kind, bounds, area, now, random = Math.random) {
    if (this.round) return false;
    const choices = [];
    if (bounds.x - area.x >= 54) choices.push(-1);
    if (area.x + area.width - bounds.x - bounds.width >= 54) choices.push(1);
    if (
      !choices.length ||
      (kind === "guess" && this.lastGame && now - this.lastGame < 900000)
    )
      return false;
    const direction = choices[Math.floor(random() * choices.length)];
    this.round = {
      id: ++this.sequence,
      kind,
      direction,
      phase: kind === "guess" ? "waiting" : "run",
      at: now,
      x: bounds.x,
    };
    if (kind === "guess") this.lastGame = now;
    return true;
  }
  guess(id, choice, now) {
    const r = this.round;
    if (
      !r ||
      r.phase !== "waiting" ||
      id !== r.id ||
      ![-1, 1].includes(choice) ||
      now - r.at >= 8000
    )
      return false;
    r.phase = "run";
    r.at = now;
    r.correct = choice === r.direction;
    this.lastOutcome = "参与猜方向";
    return true;
  }
  step(now) {
    const r = this.round;
    if (!r) return;
    const age = now - r.at;
    if (r.phase === "waiting") {
      if (age < 8000) return;
      this.round = null;
      this.lastOutcome = "猜方向超时";
      return { timeout: true };
    }
    const moving = age < 450;
    const x =
      r.x + Math.round(54 * Math.min(1, Math.max(0, age / 450))) * r.direction;
    if (moving) return { x, mode: "run", direction: r.direction };
    if (r.kind === "pass" && age < 1000)
      return { x, mode: "gaze", direction: -r.direction };
    this.round = null;
    return {
      x,
      mode: "rest",
      direction: r.kind === "guess" ? r.direction : -r.direction,
      text:
        r.kind === "guess" ? (r.correct ? "被你猜到了。" : "嘿嘿，这边。") : "",
    };
  }
  catchReaction(now) {
    if (now - this.lastCatch < 60000) return "sway";
    this.lastCatch = now;
    return "我刚才跑到哪儿了？";
  }
}
module.exports = { PlayfulPet, question };
