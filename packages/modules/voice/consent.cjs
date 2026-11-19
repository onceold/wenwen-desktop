const { randomUUID } = require("node:crypto");

class VoiceConsent {
  #epoch = 0;
  #state = "off";
  #ticket = null;
  #requestPermission;
  constructor(requestPermission) {
    this.#requestPermission = requestPermission;
  }
  get state() {
    return this.#state;
  }
  async enable(visible) {
    if (visible !== true || !["off", "denied"].includes(this.#state))
      return false;
    const epoch = ++this.#epoch;
    this.#state = "permission-needed";
    let granted = false;
    try {
      granted = (await this.#requestPermission()) === true;
    } catch {}
    if (epoch !== this.#epoch) return false;
    this.#state = granted ? "ready" : "denied";
    return granted;
  }
  begin(visible) {
    if (visible !== true || this.#state !== "ready") return null;
    this.#state = "consent-pending";
    return (this.#ticket = randomUUID());
  }
  confirm(ticket, visible) {
    if (this.#state !== "consent-pending" || ticket !== this.#ticket)
      return false;
    this.cancel();
    return visible === true;
  }
  cancel() {
    if (this.#state === "consent-pending") this.#state = "ready";
    this.#ticket = null;
  }
  disable() {
    this.#epoch++;
    this.cancel();
    this.#state = "off";
  }
}
module.exports = { VoiceConsent };
