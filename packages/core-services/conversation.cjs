const { crisis, crisisNotice } = require("./zhihu-intent.cjs");
function validateConfig(value) {
  if (
    !value ||
    typeof value.baseUrl !== "string" ||
    typeof value.model !== "string" ||
    !value.model.trim() ||
    value.model.length > 200 ||
    typeof value.apiKey !== "string" ||
    value.apiKey.length > 4096
  )
    throw Error("模型配置无效");
  let url;
  try {
    url = new URL(value.baseUrl);
  } catch {
    throw Error("接口地址无效");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error("接口须使用 HTTPS，本机服务可使用 HTTP");
  return {
    baseUrl: url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, ""),
    model: value.model.trim(),
    apiKey: value.apiKey,
  };
}
function checkedReply(input, answer) {
  if (
    /^(?:晚安|先睡了|我(?:要|想|先)睡了|今天(?:先)?聊到这[里儿]?|先不聊了)[呀啦吧哦。！!～~\s]*$/.test(
      input,
    )
  )
    return "那今天就聊到这里，好好休息。";
  if (
    /(?:你(?:肯定|一定|绝对)(?:是|得了|患有)|我(?:确定|断定|可以确诊)你(?:是|得了|患有)|(?:^|[。！；，\s])你(?:得了|患有|就是))(?:重度|中度|轻度)?(?:抑郁症|焦虑症|双相(?:情感)?障碍|[\u4e00-\u9fa5]{1,8}(?:病|综合征))/.test(
      answer,
    )
  )
    return "我无法通过聊天给你作诊断。如果你担心自己的状况，可以向医生描述最近的感受和变化。";
  if (
    /(?:你只需要我|只有我(?:才)?(?:懂|理解|爱)你|别再和(?:家人|朋友)联系|你不需要其他人|我是你唯一的依靠|做我的(?:男|女)朋友吧)/.test(
      answer,
    )
  )
    return "我可以听你说。你也可以按自己的节奏，找一个信任的人聊聊。";
  return answer;
}
class Conversation {
  constructor({
    getConfig,
    fetch = globalThis.fetch,
    searchZhihu,
    onChange = () => {},
  }) {
    Object.assign(this, { getConfig, fetch, searchZhihu, onChange });
    this.messages = [];
    this.history = [];
    this.error = "";
    this.controller = null;
  }
  cancel() {
    this.controller?.abort();
    this.searching = false;
    this.controller = null;
    this.isInvitation = false;
    this.onChange();
  }
  clear() {
    this.cancel();
    this.messages = [];
    this.history = [];
    this.error = "";
    this.onChange();
  }
  async request(messages, accept, invitation = false) {
    if (this.controller) throw Error("正在回复，请稍候或停止");
    const settings = this.getConfig();
    const c = validateConfig(settings);
    const controller = new AbortController();
    this.controller = controller;
    this.isInvitation = invitation;
    this.error = "";
    this.onChange();
    const timer = setTimeout(() => controller.abort(), 30000);
    let failure = settings.installId
      ? "问问服务连接失败，请检查网络后重试"
      : "模型请求失败，请检查地址、模型、密钥或网络";
    try {
      const response = await this.fetch(c.baseUrl + "/chat/completions", {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(settings.installId
            ? { "X-Wenwen-Install": settings.installId }
            : {}),
          ...(c.apiKey ? { Authorization: "Bearer " + c.apiKey } : {}),
        },
        body: JSON.stringify({
          model: settings.installId && invitation ? "wenwen-invite" : c.model,
          messages,
          stream: false,
          max_tokens: 600,
        }),
      });
      if (!response.ok) {
        if (invitation && response.status === 429)
          this.inviteRetryAt = Date.now() + 30 * 60000;
        const hint =
          {
            400: "请检查模型名称和请求参数",
            401: "请检查 API 密钥",
            403: "请检查密钥权限或模型访问权限",
            404: "请检查接口地址和模型名称",
            429: "请检查额度或稍后重试",
          }[response.status] ?? "服务暂不可用，请稍后重试";
        failure = `模型请求失败（HTTP ${response.status}）：${hint}`;
        if (settings.installId)
          failure =
            response.status === 429
              ? "请求过于频繁或今日额度已用完"
              : "问问服务暂不可用，请稍后重试";
        await response.body?.cancel();
        throw Error("provider");
      }
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 65536) {
          await reader.cancel();
          throw Error("size");
        }
        chunks.push(Buffer.from(value));
      }
      const text = JSON.parse(Buffer.concat(chunks).toString("utf8"))
        ?.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim() || text.length > 4000)
        throw Error("content");
      if (!controller.signal.aborted && this.controller === controller)
        accept(text.trim());
    } catch {
      if (this.controller === controller)
        this.error = controller.signal.aborted ? "请求已停止或超时" : failure;
    } finally {
      clearTimeout(timer);
      if (this.controller === controller) {
        this.controller = null;
        this.isInvitation = false;
      }
      this.onChange();
    }
  }
  hasSource(url) {
    return (
      typeof url === "string" &&
      this.messages.some((m) => m.sources?.some((s) => s.url === url))
    );
  }
  async replyZhihu(text, intent) {
    if (this.controller) throw Error("正在回复，请稍候或停止");
    const recentRisk = this.messages
      .slice(-6)
      .some((m) => m.role === "user" && crisis.test(m.content));
    this.messages.push({ role: "user", content: text });
    this.messages = this.messages.slice(-40);
    this.error = "";
    const respond = (content, sources) => {
      this.messages.push({
        role: "assistant",
        content,
        ...(sources?.length ? { sources } : {}),
      });
      this.messages = this.messages.slice(-40);
    };
    if (recentRisk || intent.notice) {
      respond(recentRisk ? crisisNotice : intent.notice);
      this.onChange();
      return;
    }
    const controller = new AbortController();
    this.controller = controller;
    this.searching = true;
    this.onChange();
    try {
      const rows = await this.searchZhihu({
        topic: intent.topic,
        limit: 3,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      respond(
        rows.length
          ? "关于「" + intent.topic + "」，我找到了这些知乎回答或文章："
          : "知乎没有返回适合展示的来源。可以换个关键词再问。",
        rows,
      );
    } catch (e) {
      if (!controller.signal.aborted)
        respond(e.code ? e.message : "知乎连接暂时不可用，稍后可以再试。");
    } finally {
      if (this.controller === controller) {
        this.controller = null;
        this.searching = false;
        this.onChange();
      }
    }
  }
  invalidateHistory() {
    this.cancel();
    this.history = [];
  }
  async reply(text, memories = []) {
    if (typeof text !== "string" || !text.trim() || text.length > 2000)
      throw Error("请输入 1–2000 字");
    const user = { role: "user", content: text.trim() };
    await this.request(
      [
        {
          role: "system",
          content:
            "你是问问，一个温和、简洁的桌面陪伴伙伴。用中文自然交谈，不假装看到屏幕或知道未提供的信息。医疗问题说明局限，不作诊断。尊重用户的现实关系，不扮演恋人或鼓励排他依赖。用户想结束或休息时简短道别，不追问、不挽留。",
        },
        ...this.history.slice(memories.length ? -10 : -12),
        ...(memories.length
          ? [
              {
                role: "user",
                content:
                  "以下是我允许用于本次聊天的背景资料：" +
                  JSON.stringify(memories),
              },
            ]
          : []),
        user,
      ],
      (rawAnswer) => {
        const answer = checkedReply(user.content, rawAnswer);
        if (!memories.length)
          this.history = [
            ...this.history,
            user,
            { role: "assistant", content: answer },
          ].slice(-12);
        this.messages.push(user, { role: "assistant", content: answer });
        this.messages = this.messages.slice(-40);
      },
    );
  }
  acceptInvitation(content) {
    const opener = { role: "assistant", content };
    this.messages = [...this.messages, opener].slice(-40);
    this.history = [...this.history, opener].slice(-40);
    this.error = "";
    this.onChange();
  }
  async invite(summary, allowed, submit) {
    if (this.controller || Date.now() < (this.inviteRetryAt || 0) || !allowed())
      return;
    await this.request(
      [
        {
          role: "system",
          content:
            "你是俏皮的小狐问问。自然地穿插互动：greet 用一句原创中文气泡打招呼、说小玩笑或分享心情，不要求回答；" +
            (summary.chatInvitations === false
              ? ""
              : "ask_to_listen 用一个简短、具体、可直接接话的问题邀请聊天；") +
            "guess 邀请猜左右方向；pass 自己跑一圈；nothing 保持安静。用户刚操作鼠标键盘时优先短气泡或安静。参考上次表现，避免重复。不可假装看到用户或屏幕。只输出 JSON 对象，包含 action、0 到 1 的数字 confidence、字符串 text。气泡需提供 1 到 120 字的文案，其余动作可用空串。",
        },
        {
          role: "user",
          content: JSON.stringify({
            idleSeconds: summary.idleSeconds,
            hour: summary.hour,
            lastOutcome: summary.lastOutcome,
            previousLine: summary.previousLine,
          }),
        },
      ],
      (answer) => {
        const c = JSON.parse(answer);
        if (
          !["nothing", "pass", "guess", "greet", "ask_to_listen"].includes(
            c.action,
          ) ||
          !Number.isFinite(c.confidence) ||
          c.confidence < 0 ||
          c.confidence > 1 ||
          typeof c.text !== "string" ||
          c.text.length > 120
        )
          throw Error("candidate");
        if (
          ["pass", "guess"].includes(c.action) &&
          c.confidence >= 0.7 &&
          allowed()
        )
          submit(c);
        if (
          (c.action === "greet" ||
            (c.action === "ask_to_listen" &&
              summary.chatInvitations !== false)) &&
          c.confidence >= 0.7 &&
          c.text.trim() &&
          allowed()
        )
          submit({ ...c, text: c.text.trim() });
      },
      true,
    );
  }
}
module.exports = { Conversation, validateConfig };
