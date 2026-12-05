const $ = (s) => document.querySelector(s);
let pending,
  stopAfter = 0;
let signature = "",
  busy = false,
  submitting = false;
function render(s) {
  const c = s.chat;
  if (!c) return;
  if (!busy && c.busy) stopAfter = performance.now() + 200;
  busy = c.busy;
  pending = c.pending;
  $("#send").hidden = busy;
  $("#stop").hidden = !busy;
  $("#recovery").hidden = busy || (!c.error && c.config.ready);
  $("#retry").hidden = !pending || busy;
  $("#status").classList.toggle("error", !!c.error);

  $("#send").disabled = busy || !$("#input").value.trim();
  $("#stop").disabled = !busy;
  $("#status").textContent = busy
    ? c.searching
      ? "正在查知乎…"
      : "问问正在想…"
    : c.error ||
      (c.config.builtIn
        ? c.config.ready
          ? "文字与必要上下文发送至内置服务"
          : "此版本尚未连接问问内置服务"
        : "文字与必要上下文发送至自定义模型");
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
      : "主动邀请已关闭。如需预约回访，可在工作台开启。";
  const rows = pending
    ? [...c.messages, { role: "user", content: pending, pending: true }]
    : c.messages;
  const log = $("#messages"),
    bottom = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  const next = JSON.stringify(rows);
  if (next === signature) return;
  signature = next;
  if (!rows.length) {
    log.innerHTML =
      '<p class="empty"><img src="wenwen.png" alt="">今天有什么想聊的？</p>';
    return;
  }
  $("#messages").replaceChildren(
    ...rows.map((m) => {
      const p = document.createElement("p");
      p.className = m.role;
      p.textContent = m.content;
      p.setAttribute(
        "aria-label",
        (m.role === "user" ? "你：" : "问问：") + m.content,
      );
      if (!m.pending && m.role === "user") {
        const button = document.createElement("button");
        button.append(icon("bookmark"), " 记住");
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
          const details = document.createElement("details"),
            title = document.createElement("summary");
          title.append(byline);
          details.append(title, excerpt);
          link.append(" ", icon("external-link"));
          card.append(link, details);
          p.append(card);
        }
      }
      return p;
    }),
  );
  if (bottom || submitting) log.scrollTop = log.scrollHeight;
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
      $("#input").oninput();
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
$("#input").oninput = () =>
  ($("#send").disabled = busy || !$("#input").value.trim());
$("#stop").onclick = () => {
  if (performance.now() >= stopAfter) void command("chat-stop");
};
$("#retry").onclick = () => {
  if (pending && !busy) void command("chat-send", pending);
};
$("#clear").onclick = async () => {
  $("#menu").hidePopover();
  if (await ask("清空本次对话？", "已保存的记忆会保留。", "清空对话", true))
    await command("chat-clear");
};
$("#configure").onclick = $("#settings").onclick = () => {
  if ($("#menu").matches(":popover-open")) $("#menu").hidePopover();
  command("model-settings");
};
