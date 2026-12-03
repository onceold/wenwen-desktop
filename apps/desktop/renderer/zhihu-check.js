(() => {
  const check = document.querySelector("#zhihu-check");
  const start = check.querySelector("#zhihu-start");
  const stop = check.querySelector("#zhihu-stop");
  const status = check.querySelector("[role=status]");
  const list = check.querySelector("ul");
  let generation = 0;
  function clear() {
    generation++;
    status.textContent = "";
    list.replaceChildren();
    start.disabled = false;
    stop.hidden = true;
    void window.treehole.command("zhihu-stop");
  }
  stop.onclick = () => {
    clear();
    status.textContent = "已取消";
  };
  check.ontoggle = () => {
    if (!check.open) clear();
  };
  window.addEventListener("pagehide", clear);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clear();
  });
  document.querySelectorAll("[data-view]").forEach((button) =>
    button.addEventListener("click", () => {
      if (button.dataset.view !== "settings" && check.open) check.open = false;
    }),
  );
  start.onclick = async () => {
    if (start.disabled) return;
    const current = ++generation;
    list.replaceChildren();
    status.textContent = "正在检索…";
    start.disabled = true;
    stop.hidden = false;
    try {
      const reply = await window.treehole.command("zhihu-check");
      if (current !== generation) return;
      if (!reply.ok) {
        status.textContent = reply.error.message;
        return;
      }
      status.textContent = reply.data.length ? "检索完成" : "没有可展示的来源";
      for (const [index, row] of reply.data.entries()) {
        const li = document.createElement("li");
        const open = document.createElement("button");
        open.type = "button";
        open.textContent = row.title;
        open.onclick = async () => {
          const result = await window.treehole.command("zhihu-open", index);
          if (!result.ok && current === generation)
            status.textContent = result.error.message;
        };
        const byline = document.createElement("p");
        byline.textContent =
          row.source +
          " · " +
          row.author +
          " · " +
          new Date(row.fetchedAt).toLocaleString();
        const excerpt = document.createElement("p");
        excerpt.textContent = "来源摘要　" + row.sourceExcerpt;
        li.append(open, byline, excerpt);
        list.append(li);
      }
    } catch {
      if (current === generation) status.textContent = "未能连接问问主体";
    } finally {
      if (current === generation) {
        start.disabled = false;
        stop.hidden = true;
      }
    }
  };
})();
