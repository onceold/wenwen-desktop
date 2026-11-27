const $ = (s) => document.querySelector(s);
let state;
let dirty = false;
async function command(name, payload) {
  const r = await window.treehole.command(name, payload);
  if (!r.ok) throw Error(r.error.message);
  return r.data;
}
function status(text) {
  $("#save-status").textContent = text;
}
function render(s) {
  if (
    state &&
    (JSON.stringify(state.settings) !== JSON.stringify(s.settings) ||
      JSON.stringify(state.modules) !== JSON.stringify(s.modules))
  )
    $("#autonomy-result").textContent = "";
  state = s;
  $("#autonomy-saved").textContent = s.settings.proactiveEnabled
    ? "已保存：允许主动开口"
    : "已保存：主动开口已关闭";
  renderChat(s.chat);
  $(".version").textContent = `主体预览版 / ${s.version}`;
  $("#proactive-status").textContent = s.settings.proactiveEnabled
    ? "由规则控制主动开口"
    : "默认保持安静";
  $("#rule-reason").textContent = s.rule.reason;
  $("#budget-count").textContent = s.usage.count;
  $("#budget-interval").textContent = s.settings.minIntervalMinutes;
  $("#budget-limit").textContent = s.settings.dailyLimit;
  $("#module-count").textContent =
    `${s.modules.filter((m) => m.status === "running").length} 个模块运行中`;
  $("#pet-toggle").textContent = s.petVisible ? "隐藏桌宠" : "显示桌宠";
  $("#data-path").textContent = s.dataPath;
  if (!dirty) {
    const f = $("#settings-form");
    for (const [k, v] of Object.entries(s.settings)) {
      if (f.elements[k]) {
        if (typeof v === "boolean") f.elements[k].checked = v;
        else f.elements[k].value = v;
      }
    }
  }
  $("#module-list").replaceChildren(
    ...s.modules.map((m) => {
      const el = document.createElement("article");
      el.className = "panel module-card";
      const tag = document.createElement("span");
      tag.className = "pill";
      tag.textContent = {
        running: "● 运行中",
        stopped: "○ 已停用",
        error: "! 加载失败",
      }[m.status];
      const title = document.createElement("h3");
      title.textContent = m.name;
      const desc = document.createElement("p");
      desc.textContent = m.description;
      const meta = document.createElement("p");
      meta.textContent = `${m.id} · v${m.version} · 契约 v1`;
      const b = document.createElement("button");
      b.textContent = m.status === "running" ? "停用模块" : "启用模块";
      b.onclick = () =>
        act(async () => {
          await command("module", {
            id: m.id,
            enabled: m.status !== "running",
          });
          status("模块状态已保存");
        });
      el.append(tag, title, desc, meta, b);
      if (m.error) {
        const p = document.createElement("p");
        p.textContent = m.error;
        el.append(p);
      }
      return el;
    }),
  );
}
async function act(fn) {
  try {
    await fn();
  } catch (e) {
    status(e.message);
  }
}
for (const b of document.querySelectorAll("[data-view]"))
  b.onclick = () => {
    for (const v of document.querySelectorAll(".view"))
      v.hidden = v.id !== b.dataset.view;
    for (const n of document.querySelectorAll("nav button"))
      n.classList.toggle("active", n.dataset.view === b.dataset.view);
    $("#page-title").textContent = {
      home: "陪你一起，慢慢找到答案。",
      modules: "一起长出，新的能力。",
      settings: "陪伴的节奏，由你决定。",
    }[b.dataset.view];
  };
$("#preview").onclick = () =>
  act(async () => {
    await command("preview");
    status("问问向你打了个招呼");
  });
$("#pet-toggle").onclick = () => act(() => command("pet", !state.petVisible));
$("#background").onclick = () => act(() => command("background"));
$("#settings-form").oninput = () => {
  dirty = true;
};
$("#active-rhythm").onclick = () => {
  const f = $("#settings-form");
  dirty = true;
  f.elements.minIntervalMinutes.value = 5;
  f.elements.dailyLimit.value = 10;
  status("已填入活跃频率，点击保存设置后生效");
};
$("#settings-form").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const f = e.target;
    const p = { proactiveEnabled: f.elements.proactiveEnabled.checked };
    for (const k of [
      "dailyLimit",
      "minIntervalMinutes",
      "quietStart",
      "quietEnd",
    ])
      p[k] = Number(f.elements[k].value);
    const s = await command("settings", p);
    dirty = false;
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

let chatConfigLoaded = false,
  chatSignature = "";
function renderChat(c) {
  if (!c) return;
  if (!chatConfigLoaded) {
    const f = $("#model-form");
    f.elements.baseUrl.value = c.config.baseUrl;
    f.elements.model.value = c.config.model;
    chatConfigLoaded = true;
  }
  $("#chat-status").textContent = c.busy
    ? "问问正在思考…"
    : c.error ||
      (c.config.builtIn
        ? c.config.ready
          ? "问问内置服务"
          : "此版本尚未连接问问内置服务"
        : c.config.model
          ? "模型已配置" + (c.config.hasKey ? " · 密钥已加密保存" : "")
          : "请先配置模型连接");
  $("#chat-send").disabled = c.busy;
  $("#chat-stop").disabled = !c.busy;
  const signature = JSON.stringify(c.messages);
  if (signature === chatSignature) return;
  chatSignature = signature;
  $("#chat-messages").replaceChildren(
    ...c.messages.map((m) => {
      const p = document.createElement("p");
      p.textContent = (m.role === "user" ? "你：" : "问问：") + m.content;
      return p;
    }),
  );
  $("#chat-messages").scrollTop = $("#chat-messages").scrollHeight;
}
$("#model-form").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const f = e.target;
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
      !window.confirm("清除已保存的自定义地址、模型和密钥，改用问问内置服务？")
    )
      return;
    chatConfigLoaded = false;
    await command("model-save", { mode: "builtin" });
    $("#model-form").reset();
  });
$("#chat-form").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    await command("chat-send", $("#chat-input").value);
    $("#chat-input").value = "";
  });
};
$("#chat-stop").onclick = () => act(() => command("chat-stop"));
$("#chat-clear").onclick = () => act(() => command("chat-clear"));
