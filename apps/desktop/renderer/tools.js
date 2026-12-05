const $ = (s) => document.querySelector(s);
let pointer,
  outside = false,
  focusPage;
function render(s) {
  const expanded = s.toolsPage === "actions";
  $("#actions").hidden = !expanded;
  $("#menu").hidden = expanded;
  $("#motion").checked = s.reduced;
  const disabled =
    !s.petState.active ||
    !s.modules.some((m) => m.id === "autonomy" && m.status === "running");
  for (const b of document.querySelectorAll("[data-pet-action]")) {
    b.disabled = disabled;
    b.setAttribute("aria-pressed", b.dataset.petAction === s.petMotion);
  }
  $("#hint").textContent = disabled
    ? "请启用桌宠在场和自主行动模块"
    : s.petMotion === "auto"
      ? "动作至少间隔 90 秒 · " + s.motionStatus
      : "AI 联网安排动作，间隔至少 90 秒。";
  if (focusPage !== s.toolsPage) {
    $("#failure").textContent = "";
    focusPage = s.toolsPage;
  }
}
async function send(name, value) {
  const result = await window.treehole.command(name, value);
  if (!result.ok) $("#failure").textContent = result.error.message;
  return result;
}
$("#back").onclick = () => send("tools", "menu");
$("#actions-toggle").onclick = () => send("tools", "actions");
$("#open").onclick = () => send("show-main");
$("#chat-open").onclick = () => send("chat-open");
$("#motion").onchange = (e) => send("reduce", e.target.checked);
for (const [i, [id, name, glyph]] of modes.entries()) {
  const b = document.createElement("button");
  b.append(icon(glyph), name);
  b.dataset.petAction = id;
  b.onclick = () => send("pet-mode", id);
  $(i < 2 ? "#choice" : i < 11 ? "#moves" : "#objects").append(b);
}
const hold = $("#voice-hold");
function endHold(ok) {
  if (pointer === undefined) return;
  pointer = undefined;
  hold.lastChild.textContent = "按住说话";
  send(ok ? "voice-release" : "voice-cancel");
}
function inside(e) {
  return hold.contains(document.elementFromPoint(e.clientX, e.clientY));
}
hold.onpointerdown = (e) => {
  if (e.button || pointer !== undefined) return;
  pointer = e.pointerId;
  hold.setPointerCapture(pointer);
  outside = false;
  hold.lastChild.textContent = "松开发送";
  send("voice-open");
};
hold.onpointermove = (e) => {
  if (pointer !== e.pointerId || outside === !inside(e)) return;
  outside = !inside(e);
  hold.lastChild.textContent = outside ? "松开取消" : "松开发送";
  send("voice-outside", outside);
};
hold.onpointerup = (e) => {
  if (pointer === e.pointerId) endHold(inside(e));
};
hold.onlostpointercapture = hold.onpointercancel = (e) => {
  if (pointer === e.pointerId) endHold(false);
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    endHold(false);
    send("tools", "close");
  }
});
window.treehole.subscribe(render);
send("snapshot").then((r) => {
  if (r.ok) render(r.data);
});
