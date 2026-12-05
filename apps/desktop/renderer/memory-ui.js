const editor = document.createElement("dialog");
editor.id = "memory-editor";
editor.setAttribute("aria-labelledby", "memory-title");
editor.innerHTML = `<form id="memory-fields"><div class="line"><h2 id="memory-title"></h2><button type="button" class="link" id="memory-x" aria-label="关闭">×</button></div>
<div class="form-body">
<label>记住什么<textarea name="content" autofocus maxlength="500" required rows="3"></textarea></label>
<label>保存原因<input name="reason" required maxlength="160"></label>
<div class="pair"><label>层级<select name="level"><option>工作</option><option>情景</option><option selected>语义</option><option>核心</option></select></label>
<label>到期日<input name="expiry" type="date"></label></div>
<small>到期日结束后休眠。</small>
<label><input name="pinned" type="checkbox"> 钉住这条记忆</label>
<label class="notice line"><span>允许聊天时发给模型<small id="permission"></small></span><input type="checkbox" role="switch" name="allowed"></label></div>
<div role="alert" id="memory-error"></div><footer><button type="button" id="memory-cancel">取消</button><button class="primary" type="submit">保存记忆</button></footer></form>`;
document.body.append(editor);
editor.querySelector("#memory-x").onclick = () => editor.close();
function permission() {
  editor.querySelector("#permission").textContent = fields.elements.allowed
    .checked
    ? "聊天时可发送相关记忆"
    : "当前仅保存在本机";
}
editor.onchange = permission;
let selected, lastList;
const fields = document.getElementById("memory-fields");
const list = document.getElementById("memory-list");
let editing;
function openMemoryEditor(row = {}) {
  editing = row;
  fields.reset();
  for (const name of ["content", "reason", "level"])
    if (row[name]) fields.elements[name].value = row[name];
  for (const name of ["pinned", "allowed"])
    fields.elements[name].checked = !!row[name];
  if (row.expires) {
    const date = new Date(row.expires - 1);
    fields.elements.expiry.value = new Date(
      date.getTime() - date.getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 10);
  }
  document.getElementById("memory-error").textContent = "";
  editor.querySelector("#memory-title").textContent = row.id
    ? "编辑记忆"
    : "新增记忆";
  permission();
  editor.showModal();
  editor.querySelector(".form-body").scrollTop = 0;
}
async function memoryCommand(name, payload) {
  const result = await window.treehole.command(name, payload);
  if (!result.ok) throw Error(result.error.message);
  return result.data;
}
fields.onsubmit = async (event) => {
  event.preventDefault();
  const f = fields.elements;
  const expiry = f.expiry.value ? new Date(f.expiry.value + "T00:00:00") : null;
  if (expiry) expiry.setDate(expiry.getDate() + 1);
  try {
    await memoryCommand("memory-save", {
      id: editing.id,
      revision: editing.revision,
      content: f.content.value,
      reason: f.reason.value,
      level: f.level.value,
      expires: expiry?.getTime() ?? null,
      pinned: f.pinned.checked,
      allowed: f.allowed.checked,
    });
    editor.close();
    if (list) await refreshMemories();
    else document.getElementById("status").textContent = "已保存到本机记忆";
  } catch (e) {
    document.getElementById("memory-error").textContent = e.message;
  }
};
document.getElementById("memory-cancel").onclick = () => editor.close();
async function refreshMemories() {
  try {
    const rows = await memoryCommand("memory-list");
    const key = JSON.stringify(rows);
    if (lastList === key) return;
    lastList = key;
    list.replaceChildren();
    const detail = document.querySelector("#memory-detail");
    detail.replaceChildren();
    document.querySelector("#memory-empty").hidden = !!rows.length;
    document.querySelector("#library").hidden = !rows.length;
    if (!rows.some((row) => row.id === selected)) selected = rows[0]?.id;
    function label(tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      return el;
    }
    for (const row of rows) {
      const b = label("button", row.content);
      const access = row.allowed ? "允许发给模型" : "仅本机";
      const info = label(
        "small",
        " " + access + " · " + row.state + (row.pinned ? " · 已钉住" : ""),
      );
      info.prepend(icon(row.allowed ? "cloud" : "lock"));
      b.append(info);
      list.append(b);
      function choose() {
        selected = row.id;
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        b.setAttribute("aria-current", "true");
        const edit = label("button", "编辑"),
          remove = label("button", "删除");
        edit.id = "edit-memory";
        edit.className = "primary";
        remove.className = "link";
        edit.onclick = () => openMemoryEditor(row);
        remove.onclick = async () => {
          if (
            !(await ask(
              "删除这条记忆？",
              "将从本机删除「" + row.content.slice(0, 45) + "」。",
              "删除记忆",
              true,
            ))
          )
            return;
          try {
            await memoryCommand("memory-delete", row.id);
            await refreshMemories();
          } catch (e) {
            memoryStatus(e.message);
          }
        };
        const meta = document.createElement("dl");
        for (const [name, value] of Object.entries({
          来源: row.source,
          层级: row.level,
          到期日: row.expires
            ? new Date(row.expires - 1).toLocaleDateString()
            : "未设置",
          原因: row.reason,
        }))
          meta.append(label("dt", name), label("dd", value));
        const back = label("button", "返回列表");
        back.className = "link back";
        back.onclick = () => {
          list.parentElement.classList.remove("selected");
          b.focus();
        };
        detail.replaceChildren(
          back,
          label("h2", "记忆详情"),
          label("p", row.content),
          info.cloneNode(true),
          meta,
          edit,
          remove,
        );
      }
      b.onclick = () => {
        choose();
        list.parentElement.classList.add("selected");
      };
      if (selected === row.id) choose();
    }
    memoryStatus("");
  } catch (e) {
    memoryStatus(e.message);
  }
}
function memoryStatus(text) {
  document.getElementById("memory-status").textContent = text;
}
if (list) {
  document.getElementById("memory-add").onclick = () =>
    openMemoryEditor({ reason: "用户手动保存" });
  document.getElementById("memory-import").onclick = async () => {
    if (
      !(await ask(
        "从旧版导入？",
        "导入选定旧库中的记忆和删除记录？旧库中已删除的条目也将从当前库移除。导入项仅保存在本机，请在列表核对内容后按需开启模型使用。",
        "选择旧库",
      ))
    )
      return;
    try {
      await memoryCommand("memory-import");
      await refreshMemories();
    } catch (e) {
      memoryStatus(e.message);
    }
  };
  document.getElementById("memory-refresh").onclick = refreshMemories;
  window.addEventListener("focus", () => {
    if (!document.querySelector("#memory").hidden) refreshMemories();
  });
}
