const $ = (s) => document.querySelector(s);
let signature = "",
  busy = false;
function render(s) {
  const c = s.chat;
  if (!c) return;
  busy = c.busy;
  $("#send").disabled = busy;
  $("#stop").disabled = !busy;
  $("#status").textContent = busy
    ? "问问正在想…"
    : c.error ||
      (c.config.builtIn
        ? c.config.ready
          ? "问问云端对话 · 发送文字及必要上下文，不上传录音"
          : "此版本尚未连接问问内置服务"
        : "对话仅保留在本次运行中");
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
  if (busy) return;
  const value = $("#input").value;
  if (await command("chat-send", value)) {
    $("#input").value = "";
    $("#input").focus();
  }
};
$("#input").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!busy) $("#form").requestSubmit();
  }
};
$("#stop").onclick = () => command("chat-stop");
$("#clear").onclick = () => command("chat-clear");
$("#settings").onclick = () => command("show-main");
window.addEventListener("focus", () => $("#input").focus());
