const editor = document.getElementById("memory-editor");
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
  editor.showModal();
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
    list.replaceChildren();
    for (const row of rows) {
      const card = document.createElement("article"),
        title = document.createElement("h3"),
        desc = document.createElement("p"),
        edit = document.createElement("button"),
        remove = document.createElement("button");
      title.textContent = row.content;
      desc.textContent = [
        row.level,
        row.state,
        row.source,
        row.reason,
        row.pinned ? "已钉住" : "",
        row.allowed ? "允许用于聊天" : "仅本地",
        row.expires
          ? "到期：" + new Date(row.expires - 1).toLocaleDateString()
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
      edit.textContent = "编辑";
      edit.onclick = () => openMemoryEditor(row);
      remove.textContent = "删除";
      remove.onclick = async () => {
        if (!confirm("从本机删除这条记忆？")) return;
        try {
          await memoryCommand("memory-delete", row.id);
          await refreshMemories();
        } catch (e) {
          memoryStatus(e.message);
        }
      };
      card.append(title, desc, edit, remove);
      list.append(card);
    }
    memoryStatus(rows.length ? "" : "还没有保存记忆");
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
      !confirm(
        "导入选定旧库中的记忆和删除记录？旧库中已删除的条目也将从当前库移除。导入项仅保存在本机，请在列表核对内容后按需开启模型使用。",
      )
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
  window.addEventListener("focus", refreshMemories);
  refreshMemories();
}
