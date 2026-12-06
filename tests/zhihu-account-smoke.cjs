const assert = require("node:assert/strict");
const { shell } = require("electron");
module.exports = async function checkAccount(main) {
  const run = (js) => main.webContents.executeJavaScript(js);
  const wait = async (text) => {
    for (let i = 0; i < 100; i++) {
      if (
        (await run(
          'document.querySelector("#zhihu-account [role=status]").textContent',
        )) === text
      )
        return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error("未出现 " + text);
  };
  const action = () =>
    run('document.querySelector("#zhihu-account button").click()');
  const oldOpen = shell.openExternal,
    original = globalThis.fetch;
  let cancel = false,
    opened = false;
  shell.openExternal = async (href) => {
    opened = true;
    if (cancel) return;
    const start = new URL(href.replace(/^microsoft-edge:/, "")),
      local = "http://127.0.0.1:" + start.searchParams.get("port");
    const r = await original(
      local + "/return/" + start.searchParams.get("device"),
      {
        method: "POST",
        headers: { Origin: local, "Content-Type": "text/plain" },
        body: "ticket=fixture." + "a".repeat(43),
      },
    );
    assert.equal(r.status, 200);
  };
  globalThis.fetch = async (url, opts) => {
    if (url === "https://test.wenwen.icu/auth/zhihu/redeem")
      return Response.json(
        { authorized: true, name: "样例账号", expiresAt: Date.now() + 600000 },
        {
          headers: {
            "Set-Cookie":
              "__Host-wenwen-zhihu=sample.fixture; Path=/; HttpOnly; Secure",
          },
        },
      );
    return original(url, opts);
  };
  try {
    await run(
      'document.querySelector("nav [data-view=settings]").click();document.querySelector("[data-pane=zhihu-account]").click()',
    );
    await wait("尚未登录");
    await action();
    await wait("已登录 · 样例账号");
    assert.ok(opened);
    await action();
    await wait("已退出知乎登录");
    cancel = true;
    await action();
    await run('document.querySelector("#cancel-zhihu-account").click()');
    await wait("已取消知乎登录");
  } finally {
    shell.openExternal = oldOpen;
    globalThis.fetch = original;
  }
};
