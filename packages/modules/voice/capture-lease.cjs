const { VoiceConsent } = require("./consent.cjs");

class CaptureLease {
  constructor({
    visible,
    permission,
    expire,
    schedule = setTimeout,
    clear = clearTimeout,
  }) {
    Object.assign(this, { visible, expire, schedule, clear });
    this.gate = new VoiceConsent(permission);
    this.active = false;
    this.used = false;
    this.closed = false;
  }
  async prepare() {
    if (this.closed || !(await this.gate.enable(this.visible()))) return null;
    return this.gate.begin(this.visible());
  }
  confirm(ticket) {
    if (
      this.closed ||
      this.active ||
      !this.gate.confirm(ticket, this.visible())
    )
      return false;
    this.active = true;
    this.timer = this.schedule(() => {
      this.close();
      this.expire();
    }, 60000);
    return true;
  }
  check(type) {
    return this.active && type === "audio" && this.visible();
  }
  request(types) {
    if (
      this.used ||
      !Array.isArray(types) ||
      types.length !== 1 ||
      !this.check(types[0])
    )
      return false;
    this.used = true;
    return true;
  }
  close() {
    this.closed = true;
    this.active = false;
    this.clear(this.timer);
    this.gate.disable();
  }
}
module.exports = { CaptureLease };
