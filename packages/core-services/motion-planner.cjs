const { Conversation } = require("./conversation.cjs");
const { autoModes, minSeconds, maxSeconds } = require("./presence-cycle.cjs");
const minute = 60000;
// Separate transport state keeps background errors and messages out of chat.
// Built-in requests still use the gateway's shared proactive quota.
class MotionPlanner {
  constructor(cycle, transport) {
    this.cycle = cycle;
    this.client = new Conversation(transport);
    this.retryAt = 0;
    this.status = "等待 AI 安排动作";
  }
  cancel() {
    if (!this.client.controller) return;
    this.pending = null;
    this.client.cancel();
    this.status = "AI 动作已暂停，稍后再试";
  }
  forget() {
    this.cancel();
    this.cycle.forget();
    this.retryAt = 0;
    this.status = "等待 AI 安排动作";
  }
  async refresh(now, hour, allowed) {
    if (this.client.controller || now < this.retryAt || !allowed()) return;
    this.retryAt = now + 2 * minute;
    this.status = "AI 正在安排动作";
    const current = {};
    this.pending = current;
    let accepted = false;
    try {
      await this.client.request(
        [
          {
            role: "system",
            content:
              '为桌宠问问编排一组可循环的安静动作。只输出 JSON 对象，格式 {"steps":[{"mode":"gaze","seconds":90}]}。' +
              "给出 8 到 12 步，从一个轻微的小动作开始。mode 只选 " +
              autoModes.join(", ") +
              "。避免相邻重复，偶尔才跑跳。短动作演完会安静待机，idle 是待机，rest 是闭眼休息。" +
              "seconds 是到下一步的秒数，一般取 " +
              minSeconds +
              "，休息时可稍长，必须为 " +
              minSeconds +
              " 至 " +
              maxSeconds +
              " 的整数。",
          },
          {
            role: "user",
            content: JSON.stringify({ hour, mode: this.cycle.mode }),
          },
        ],
        (answer) => {
          if (!allowed()) return;
          this.cycle.load(answer);
          accepted = true;
        },
        true,
      );
    } catch {
      /* Invalid configuration, including unavailable key storage. */
    }
    if (this.pending !== current) return;
    this.pending = null;
    this.retryAt = now + (accepted ? 120 : 30) * minute;
    this.status = accepted
      ? "AI 已安排动作"
      : this.cycle.steps.length
        ? "暂时沿用上次 AI 安排"
        : "AI 暂不可用，安静待机，稍后重试";
  }
}
module.exports = { MotionPlanner };
