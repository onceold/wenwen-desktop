(() => {
  const pane = document.querySelector("#zhihu-account");
  const message = pane.querySelector("[role=status]");
  const action = pane.querySelector("button");
  const cancel = pane.querySelector("#cancel-zhihu-account");
  cancel.onclick = () => window.treehole.command("zhihu-account-cancel");
  let loggedIn = false;
  let busy = false;
  let expiry;
  function display(authorized, text) {
    loggedIn = authorized;
    action.textContent = authorized ? "退出知乎登录" : "使用知乎账号登录";
    message.textContent = text;
  }
  async function run(operation) {
    if (busy) return;
    busy = true;
    action.disabled = true;
    cancel.hidden = operation !== "login";
    message.textContent = {
      login: "请在系统浏览器中登录知乎并确认授权…",
      logout: "正在退出…",
      status: "正在核对登录状态…",
    }[operation];
    try {
      const result = await window.treehole.command(
        "zhihu-account-" + operation,
      );
      if (!result.ok) throw Error(result.error.message);
      const { authorized, name, expiresAt } = result.data;
      clearTimeout(expiry);
      display(
        authorized,
        authorized
          ? name
            ? "已登录 · " + name
            : "已登录知乎账号"
          : operation === "logout"
            ? "已退出知乎登录"
            : "尚未登录",
      );
      if (authorized)
        expiry = setTimeout(
          () => display(false, "登录已过期，请重新授权"),
          Math.max(0, expiresAt - Date.now()),
        );
    } catch (error) {
      message.textContent = error.message || "无法连接问问";
    } finally {
      cancel.hidden = true;
      busy = false;
      action.disabled = false;
    }
  }
  action.onclick = () => run(loggedIn ? "logout" : "login");
  document
    .querySelector('[data-pane="zhihu-account"]')
    .addEventListener("click", () => run("status"));
})();
