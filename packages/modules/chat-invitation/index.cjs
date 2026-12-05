module.exports = {
  id: "chat-invitation",
  name: "主动邀请聊天",
  description:
    "配合自主行动和陪伴设置发出文字邀请。点「聊聊」可以接着问问的话聊。",
  version: "1.0.0",
  apiVersion: 1,
  permissions: [],
  capabilities: ["chat.invitation"],
  decide(candidate) {
    if (candidate?.action === "ask_to_listen" && candidate.text?.trim())
      return candidate;
    return { action: "nothing", confidence: 1 };
  },
  start(ctx) {
    ctx.logger.info("started");
    return () => ctx.logger.info("stopped");
  },
};
