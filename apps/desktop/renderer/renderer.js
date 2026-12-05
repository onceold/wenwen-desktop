const $ = (s) => document.querySelector(s),
  all = (s) => document.querySelectorAll(s);
const invitationPanel = $("#pending-invitation"),
  renderInvitation = invitationControls(invitationPanel);
const rules = $("#settings-form"),
  model = $("#model-form");
let state,
  dirty = false,
  noticeTimer,
  modulesKey,
  revision = 0;
for (const select of all("[data-motion]")) {
  for (const [id, name] of modes) select.add(new Option(name, id));
  select.onchange = () => act(() => command("pet-mode", select.value));
}
const hour = (h) => String(h).padStart(2, "0") + ":00";
for (const key of ["quietStart", "quietEnd"])
  for (let i = 0; i < 24; i++)
    rules.elements[key].add(new Option(hour(i), String(i)));
function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
async function command(name, payload) {
  const r = await window.treehole.command(name, payload);
  if (!r.ok) throw Error(r.error.message);
  return r.data;
}
function status(message) {
  $("#save-status").textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("#save-status").textContent = ""), 4500);
}
async function act(fn) {
  try {
    await fn();
  } catch (e) {
    if (state) {
      modulesKey = null;
      render(state);
    }
    status(e.message);
  }
}
function current(nodes, attribute, key) {
  for (const b of nodes)
    if (b.dataset[attribute] === key) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
}
function pane(key) {
  for (const panel of all(".pane")) panel.hidden = panel.id !== key;
  current(all("aside button"), "pane", key === "advanced" ? "modules" : key);
  if (key !== "advanced") $("#zhihu-check").open = false;
  $("main").scrollTop = 0;
  status("");
}
function view(key) {
  for (const v of all(".view")) v.hidden = v.id !== key;
  current(all("nav button"), "view", key);
  $("main").scrollTop = 0;
  status("");
  if (key === "memory") void refreshMemories();
}
for (const b of all("[data-view]")) b.onclick = () => view(b.dataset.view);
for (const b of all("[data-pane]")) b.onclick = () => pane(b.dataset.pane);
pane("model");
window.treehole.onModelSettings(() => {
  view("settings");
  pane("model");
  modelTab(!state.chat.config.builtIn);
});
function modelTab(custom) {
  $("#custom").setAttribute("aria-pressed", custom);
  $("#builtin").setAttribute("aria-pressed", !custom);
  model.hidden = !custom;
  $("#builtin-info").hidden = custom;
}
$("#builtin").onclick = () => modelTab(false);
$("#custom").onclick = () => modelTab(true);
function drawModules(modules, missing) {
  $("#module-list").replaceChildren();
  $("#versions").replaceChildren();
  $("#dependency").hidden = !missing;
  $("#dependency").textContent = missing
    ? missing.name + "未运行，主动邀请暂时不可用。"
    : "";
  for (const m of modules) {
    const item = document.createElement("label");
    item.className = "row";
    item.title = m.description;
    const enabled = m.status === "running";
    const hint = document.createElement("small");
    hint.textContent =
      m.error ||
      (enabled
        ? m.id === "chat-invitation" && missing
          ? "等待" + missing.name
          : "运行中"
        : "已停用");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.role = "switch";
    toggle.checked = enabled;
    toggle.onchange = () =>
      act(async () => {
        await command("module", { id: m.id, enabled: toggle.checked });
        status("模块状态已保存");
      });
    item.append(
      icon(
        {
          "pet-presence": "monitor",
          "chat-invitation": "message-circle",
          autonomy: "activity",
        }[m.id] || "box",
      ),
      m.name,
      hint,
      toggle,
    );
    $(m.id === "example" ? "#versions" : "#module-list").append(item);
    const meta = document.createElement("small");
    meta.textContent =
      m.name + " · " + m.id + " · v" + m.version + " · " + m.description;
    $("#versions").append(meta);
  }
}
function render(s) {
  const {
    settings: g,
    chat: { config: c },
  } = s;
  if (!state) {
    model.elements.baseUrl.value = c.baseUrl;
    model.elements.model.value = c.model;
    modelTab(!c.builtIn);
  }
  const missing = s.modules.find(
    (m) =>
      ["pet-presence", "autonomy", "chat-invitation"].includes(m.id) &&
      m.status !== "running",
  );
  const key = JSON.stringify(s.modules);
  if (
    key !== modulesKey ||
    JSON.stringify(state?.settings) !== JSON.stringify(g)
  )
    $("#autonomy-result").textContent = "";
  if (key !== modulesKey) {
    drawModules(s.modules, missing);
    modulesKey = key;
  }
  state = s;
  invitationPanel.hidden = !s.invitation;
  const msg = s.invitation ? s.bubble : "";
  if (invitationPanel.querySelector("p").textContent !== msg)
    invitationPanel.querySelector("p").textContent = msg;
  renderInvitation(s.invitation);
  $("#autonomy-saved").textContent = g.proactiveEnabled
    ? "已保存：允许主动开口"
    : "已保存：主动开口已关闭";
  $(".version").textContent = "问问桌面版 / " + s.version;
  $("#data-path").textContent = s.dataPath;
  $("#connection").textContent = c.builtIn
    ? c.ready
      ? "正在使用问问内置服务"
      : "内置服务未配置，请使用自定义模型"
    : "正在使用自定义模型 · " + c.model;
  $("#use-builtin").hidden = c.builtIn;
  $("#pet-toggle").checked = s.petVisible;
  $("#proactive").checked = rules.elements.proactiveEnabled.checked =
    g.proactiveEnabled;
  $("#reduce").checked = s.reduced;
  const silent = g.silentDay === today();
  $("#silent").hidden = silent;
  $("#unsilent").hidden = !silent;
  let reason = !g.proactiveEnabled
    ? "已关闭，仍可随时聊天"
    : silent
      ? "今天保持安静，明天重新判断"
      : missing
        ? missing.name + "未运行，请检查功能模块"
        : !s.petVisible
          ? "桌宠隐藏中，暂不邀请"
          : !s.rule.allowed
            ? s.rule.reason
            : !c.ready
              ? "请先配置模型"
              : s.interactionBusy
                ? "互动结束后重新判断"
                : "已开启，由问问判断是否邀请";
  if (reason === "当前处于静默时段")
    reason =
      g.quietStart === g.quietEnd
        ? "全天静默，暂不邀请"
        : "静默时段内，" + hour(g.quietEnd) + " 后重新判断";
  $("#home-reason").textContent = reason;
  $("#rule-reason").textContent =
    reason + " · 今日 " + s.usage.count + " / " + g.dailyLimit + " 次";
  const unavailable = s.modules.some(
    (m) =>
      ["pet-presence", "autonomy"].includes(m.id) && m.status !== "running",
  );
  for (const select of all("[data-motion]")) {
    select.value = s.petMotion;
    select.disabled = unavailable;
  }
  for (const el of all("[data-motion-summary]"))
    el.textContent = unavailable
      ? "请启用桌宠在场和自主行动"
      : s.petMotion === "auto"
        ? s.reduced || s.systemReduced
          ? "减动中，动作暂停"
          : !s.petVisible
            ? "隐藏中，动作暂停"
            : "两次动作开始至少间隔 90 秒"
        : "AI 动作联网，手动选择会关闭 AI";
  $("#planner").textContent = s.motionStatus;
  if (!dirty)
    for (const k of [
      "dailyLimit",
      "minIntervalMinutes",
      "quietStart",
      "quietEnd",
    ])
      rules.elements[k].value = g[k];
  $("#dirty").textContent = dirty ? "规则尚未保存" : "";
}
for (const el of [$("#proactive"), rules.elements.proactiveEnabled])
  el.onchange = () =>
    act(() => command("settings", { proactiveEnabled: el.checked }));
$("#reduce").onchange = (e) => act(() => command("reduce", e.target.checked));
$("#start-chat").onclick = () => act(() => command("chat-open"));
$("#reset").onclick = () => {
  dirty = false;
  revision++;
  render(state);
};
function changed() {
  dirty = true;
  revision++;
  $("#dirty").textContent = "规则尚未保存";
}
$("#preview").onclick = () =>
  act(async () => {
    await command("preview");
    status("问问向你打了个招呼");
  });
$("#pet-toggle").onchange = (e) => act(() => command("pet", e.target.checked));
$("#background").onclick = () => act(() => command("background"));
rules.oninput = (e) => {
  if (e.target.name !== "proactiveEnabled") changed();
};
$("#active-rhythm").onclick = () => {
  const f = $("#settings-form");
  changed();
  f.elements.minIntervalMinutes.value = 5;
  f.elements.dailyLimit.value = 10;
  status("已填入活跃频率，点击保存设置后生效");
};
$("#settings-form").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const f = e.target;
    const p = {},
      before = revision;
    for (const k of [
      "dailyLimit",
      "minIntervalMinutes",
      "quietStart",
      "quietEnd",
    ])
      p[k] = Number(f.elements[k].value);
    const s = await command("settings", p);
    if (before === revision) dirty = false;
    render(s);
    status("设置已保存到本地");
  });
};
$("#silent").onclick = () =>
  act(async () => {
    const d = new Date();
    await command("settings", {
      silentDay: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    });
    status("今天会保持安静");
  });
$("#unsilent").onclick = () =>
  act(async () => {
    await command("settings", { silentDay: "" });
    status("已取消今日静默");
  });
window.treehole.subscribe(render);
act(async () => render(await command("snapshot")));

function checkAutonomy(simulate) {
  return act(async () => {
    const r = await command(
      "autonomy-check",
      simulate ? "simulate-idle" : undefined,
    );
    let result;
    if (!r.rule.allowed) result = "保持安静：" + r.rule.reason;
    else if (!r.moduleRunning) result = "保持安静：自主行动模块已停用";
    else if (!r.invitationsEnabled) result = "保持安静：主动邀请聊天模块已停用";
    else if (!r.contextReliable || r.idleSeconds < 0)
      result = "保持安静：无法取得可用的系统空闲状态";
    else if (r.candidate.action === "ask_to_listen")
      result = "当前适合轻声询问，最终由模型决定";
    else
      result =
        "保持安静：当前空闲 " +
        r.idleSeconds +
        " 秒，邀请的空闲范围为 0–900 秒，离开电脑过久时暂停互动";
    $("#autonomy-result").textContent =
      (simulate ? "模拟空闲 5 分钟 · " : "实测 · ") + result + "。";
  });
}
$("#autonomy-check").onclick = () => checkAutonomy(false);
$("#autonomy-simulate").onclick = () => checkAutonomy(true);

$("#model-form").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const f = e.target;
    if (
      state.chat.config.hasKey &&
      !f.elements.apiKey.value.trim() &&
      !(await ask(
        "清除原密钥？",
        "密钥栏留空将删除已保存的密钥。",
        "清除并保存",
        true,
      ))
    )
      return;
    await command("model-save", {
      baseUrl: f.elements.baseUrl.value,
      model: f.elements.model.value,
      apiKey: f.elements.apiKey.value,
    });
    f.elements.apiKey.value = "";
    status("模型连接已保存");
  });
};
$("#use-builtin").onclick = () =>
  act(async () => {
    if (
      !(await ask(
        "恢复内置服务？",
        "将清除已保存的自定义地址、模型和密钥，并清空本次聊天。",
        "确认恢复",
      ))
    )
      return;
    await command("model-save", { mode: "builtin" });
    model.reset();
    modelTab(false);
    status("已恢复内置服务");
  });
