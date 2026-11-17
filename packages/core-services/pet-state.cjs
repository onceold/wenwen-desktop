const { modes } = require("./presence-cycle.cjs");
class PetState {
  constructor(changed, now = Date.now) {
    this.changed = changed;
    this.now = now;
    this.active = true;
    this.mode = "idle";
    this.text = "";
    this.until = 0;
  }
  get() {
    return {
      mode: !this.active
        ? "idle"
        : this.text && this.now() < this.until
          ? "bubble"
          : this.mode,
      text: this.active && this.now() < this.until ? this.text : "",
      active: this.active,
    };
  }
  emit() {
    this.changed(this.get());
  }
  set(mode) {
    if (!modes.includes(mode)) throw Error("未知桌宠状态");
    this.mode = mode;
    this.emit();
  }
  say(text, duration = 8000) {
    if (
      typeof text !== "string" ||
      text.length > 120 ||
      !Number.isFinite(duration) ||
      duration < 0 ||
      duration > 30000
    )
      throw Error("气泡参数无效");
    this.text = text;
    this.until = this.now() + duration;
    this.emit();
  }
  extend(text = this.text, extra = 1400) {
    if (
      typeof text !== "string" ||
      text.length > 120 ||
      !Number.isFinite(extra) ||
      extra < 0 ||
      extra > 10000
    )
      throw Error("气泡延长参数无效");
    if (!text || this.now() >= this.until) return false;
    this.text = text;
    this.until = Math.min(this.until + extra, this.now() + 30000);
    this.emit();
    return true;
  }
  setActive(active) {
    this.active = active;
    this.text = "";
    this.mode = "idle";
    this.emit();
  }
}
function visiblePosition(saved, areas) {
  const fallback = areas[0];
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y))
    return {
      x: fallback.x + Math.max(0, fallback.width - 250),
      y: fallback.y + Math.max(0, fallback.height - 290),
    };
  const area =
    areas.find(
      (a) =>
        saved.x >= a.x &&
        saved.x < a.x + a.width &&
        saved.y >= a.y &&
        saved.y < a.y + a.height,
    ) || fallback;
  return {
    x: Math.round(
      Math.max(
        area.x,
        Math.min(saved.x, area.x + Math.max(0, area.width - 230)),
      ),
    ),
    y: Math.round(
      Math.max(
        area.y,
        Math.min(saved.y, area.y + Math.max(0, area.height - 270)),
      ),
    ),
  };
}
module.exports = { PetState, visiblePosition };
