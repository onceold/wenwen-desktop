const assert = require("node:assert/strict");
const { session } = require("electron");

// 通过隔离会话拦截请求；测试不会访问外网。
module.exports = async function checkZhihu(main) {
  const run = (script) => main.webContents.executeJavaScript(script);
  const protocol = session.fromPartition("wenwen-zhihu").protocol;
  const oldSecret = process.env.WENWEN_ZHIHU_ACCESS_SECRET;
  let count = 0;
  let release;
  const arrived = Promise.withResolvers();
  const waitStatus = async (wanted) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const text = await run(
        "document.querySelector('#zhihu-check [role=status]').textContent",
      );
      if (text === wanted) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail("未出现检索状态：" + wanted);
  };
  const click = (id) => run("document.querySelector('#" + id + "').click()");
  protocol.handle("https", async (req) => {
    assert.equal(new URL(req.url).hostname, "developer.zhihu.com");
    assert.equal(new URL(req.url).searchParams.get("Query"), "阳台薄荷怎么养");
    count++;
    if (count === 2) {
      arrived.resolve();
      await new Promise((r) => {
        release = r;
      });
    }
    const row = {
      Title: "离线验收标题",
      ContentText: "离线来源摘要",
      AuthorName: "样例作者",
      Url: "https://zhuanlan.zhihu.com/p/456",
    };
    return Response.json({
      Code: 0,
      Data: { Items: [{ ...row, Url: "" }, row] },
    });
  });
  try {
    delete process.env.WENWEN_ZHIHU_ACCESS_SECRET;
    await run(
      "document.querySelector('[data-view=settings]').click(); document.querySelector('[data-pane=advanced]').click();document.querySelector('#zhihu-check summary').click()",
    );
    await click("zhihu-start");
    await waitStatus("问问尚未配置知乎检索");
    assert.equal(count, 0);
    process.env.WENWEN_ZHIHU_ACCESS_SECRET = "offline-fixture";
    await click("zhihu-start");
    await waitStatus("检索完成");
    assert.equal(
      await run("document.querySelectorAll('#zhihu-check li').length"),
      1,
    );
    assert.match(
      await run("document.querySelector('#zhihu-check li').textContent"),
      /样例作者.*来源摘要/s,
    );
    await click("zhihu-start");
    await Promise.race([
      arrived.promise,
      new Promise((_, fail) => {
        const timer = setTimeout(() => fail(Error("未收到样例检索")), 3000);
        arrived.promise.then(() => clearTimeout(timer));
      }),
    ]);
    await click("zhihu-stop");
    release();
    await waitStatus("已取消");
    assert.equal(
      await run("document.querySelectorAll('#zhihu-check li').length"),
      0,
    );
    assert.equal(
      (await run("window.treehole.command('zhihu-open',0)")).ok,
      false,
    );
    console.log(
      "Zhihu workbench: missing credentials, attributed result, cancel passed",
    );
  } finally {
    release?.();
    protocol.unhandle("https");
    if (oldSecret === undefined) delete process.env.WENWEN_ZHIHU_ACCESS_SECRET;
    else process.env.WENWEN_ZHIHU_ACCESS_SECRET = oldSecret;
  }
};
