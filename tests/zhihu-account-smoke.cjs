const assert = require("node:assert/strict");
const { app } = require("electron");

module.exports = async function checkAccount(main) {
  const run = (script) => main.webContents.executeJavaScript(script);
  const origin = "https://test.wenwen.icu";
  const cookie = "__Host-wenwen-zhihu";
  let cancel = false;
  const intercept = (_event, win) => {
    if (win.getParentWindow() !== main) return;
    const s = win.webContents.session;
    s.protocol.handle("https", async (req) => {
      const url = new URL(req.url);
      if (url.origin !== origin) throw Error("unexpected test origin");
      if (cancel) {
        setTimeout(() => {
          if (!win.isDestroyed()) win.close();
        }, 100);
        return new Response("取消样例");
      }
      if (url.pathname === "/auth/zhihu/start") {
        await s.cookies.set({
          url: origin,
          name: cookie,
          value: "offline-fixture",
          secure: true,
          httpOnly: true,
          path: "/",
          expirationDate: Date.now() / 1000 + 1200,
        });
        return new Response(
          '<html><script>location.replace("/auth/zhihu/result?result=ok")</script></html>',
          { headers: { "Content-Type": "text/html" } },
        );
      }
      return new Response("授权完成");
    });
  };
  const original = globalThis.fetch;
  const wait = async (msg) => {
    for (let i = 0; i < 100; i++) {
      if (
        (await run(
          'document.querySelector("#zhihu-account [role=status]").textContent',
        )) === msg
      )
        return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail(
      "未出现登录状态 " +
        msg +
        "，实际显示 " +
        (await run(
          'document.querySelector("#zhihu-account [role=status]").textContent',
        )),
    );
  };
  const click = () =>
    run('document.querySelector("#zhihu-account button").click()');
  app.on("browser-window-created", intercept);
  globalThis.fetch = async (url, opts) => {
    if (url !== origin + "/auth/zhihu/session") return original(url, opts);
    assert.equal(opts.headers.Cookie, cookie + "=offline-fixture");
    return Response.json({
      authorized: true,
      name: "样例账号",
      expiresAt: Date.now() + 1200000,
    });
  };
  try {
    await run(
      'document.querySelector("nav [data-view=settings]").click(); document.querySelector("[data-pane=zhihu-account]").click()',
    );
    await wait("尚未登录");
    await click();
    await wait("已登录 · 样例账号");
    await click();
    await wait("已退出知乎登录");
    cancel = true;
    await click();
    await wait("已取消知乎登录");
    console.log(
      "Zhihu account workbench: login, profile, logout and cancel passed",
    );
  } finally {
    app.off("browser-window-created", intercept);
    globalThis.fetch = original;
  }
};
