const $ = (s) => document.querySelector(s);
let signature = "",
  busy = false,
  submitting = false;
function render(s) {
  const c = s.chat;
  if (!c) return;
  busy = c.busy;
  $("#send").disabled = busy;
  $("#stop").disabled = !busy;
  $("#status").textContent = busy
    ? c.searching
      ? "正在查知乎…"
      : "问问正在想…"
    : c.error ||
      (c.config.builtIn
        ? c.config.ready
          ? "问问云端对话 · 发送文字及必要上下文，不上传录音"
          : "此版本尚未连接问问内置服务"
        : "对话仅保留在本次运行中");
  $("#followup").hidden = !c.followupDay;
  $("#followup-label").textContent = c.followupDay
    ? c.followupDay + " 有一次回访问候"
    : "";
  $("#closing-copy").textContent = c.late
    ? "夜深了，可以放下屏幕歇一歇。结束后，下次打开会开始新的对话。"
    : "结束后，下次打开会开始新的对话。";
  $("#finish-followup").hidden =
    !s.settings.proactiveEnabled || !!c.followupDay;
  $("#followup-hint").textContent = c.followupDay
    ? "已约好 " + c.followupDay + " 问候一次。可回到聊天窗口撤销。"
    : s.settings.proactiveEnabled
      ? "想明天收到一次问候，可以单独约好。约好后随时可在聊天窗口撤销。"
      : "主动开口已关闭。如需预约回访，可在工作台开启。";
  const next = JSON.stringify(c.messages);
  if (next === signature) return;
  signature = next;
  if (!c.messages.length) {
    $("#messages").textContent = "今天有什么想聊的？";
    return;
  }
  $("#messages").replaceChildren(
    ...c.messages.map((m) => {
      const p = document.createElement("p");
      p.className = m.role;
      p.textContent = (m.role === "user" ? "你：" : "问问：") + m.content;
      if (m.role === "user") {
        const button = document.createElement("button");
        button.textContent = "记住";
        button.type = "button";
        button.onclick = () =>
          openMemoryEditor({
            content: (window.getSelection()?.toString() || m.content).slice(
              0,
              500,
            ),
            reason: "用户在聊天中确认",
          });
        p.append(" ", button);
      }
      if (m.sources) {
        for (const source of m.sources) {
          const card = document.createElement("span");
          card.className = "zhihu-source";
          const link = document.createElement("button");
          link.type = "button";
          link.textContent = source.title.replace(/<\/?em>/gi, "");
          link.title = "打开知乎原文";
          link.onclick = () => command("chat-zhihu-open", source.url);
          const byline = document.createElement("small");
          byline.textContent = "知乎 · " + source.author + " · 来源摘要";
          const excerpt = document.createElement("span");
          const plain = source.sourceExcerpt.replace(/<\/?em>/gi, "");
          excerpt.textContent =
            plain.length > 240 ? plain.slice(0, 240) + "…" : plain;
          card.append(link, byline, excerpt);
          p.append(card);
        }
      }
      return p;
    }),
  );
  $("#messages").scrollTop = $("#messages").scrollHeight;
}
async function command(name, payload) {
  try {
    const r = await window.treehole.command(name, payload);
    if (!r.ok) throw Error(r.error.message);
    render(r.data);
    return true;
  } catch (e) {
    $("#status").textContent = e.message;
    return false;
  }
}
window.treehole.subscribe(render);
command("snapshot");
$("#form").onsubmit = async (e) => {
  e.preventDefault();
  if (busy || submitting) return;
  submitting = true;
  const value = $("#input").value;
  try {
    if (await command("chat-send", value)) {
      if ($("#input").value === value) $("#input").value = "";
      $("#input").focus();
    }
  } finally {
    submitting = false;
  }
};
$("#input").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!busy) $("#form").requestSubmit();
  }
};
$("#finish").onclick = () => {
  $("#closing-error").textContent = "";
  $("#closing").showModal();
};
$("#keep-chatting").onclick = () => $("#closing").close();
async function finish(mode) {
  if (await command("chat-finish", mode)) {
    $("#input").value = "";
    $("#closing").close();
  } else {
    $("#closing-error").textContent = $("#status").textContent;
  }
}
$("#finish-only").onclick = () => finish("finish");
$("#finish-followup").onclick = () => finish("followup");
$("#revoke").onclick = () => command("followup-cancel");
$("#stop").onclick = () => command("chat-stop");
$("#clear").onclick = () => command("chat-clear");
$("#settings").onclick = () => command("show-main");
window.addEventListener("focus", () => $("#input").focus());
