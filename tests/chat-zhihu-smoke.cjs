const assert = require("node:assert/strict");
const { session, shell } = require("electron");
module.exports = async function testChatSearch(chat, main, live) {
  const topic = "新手怎么给阳台薄荷浇水";
  const protocol = session.fromPartition("wenwen-zhihu").protocol;
  const oldSecret = process.env.WENWEN_ZHIHU_ACCESS_SECRET;
  const run = (code) => chat.webContents.executeJavaScript(code);
  const send = (t) =>
    run(
      "document.querySelector('#input').value=" +
        JSON.stringify(t) +
        "; document.querySelector('#form').requestSubmit()",
    );
  let calls = 0,
    opened;
  const open = shell.openExternal;
  try {
    if (!live) {
      process.env.WENWEN_ZHIHU_ACCESS_SECRET = "offline-fixture";
      protocol.handle("https", (req) => {
        assert.equal(new URL(req.url).searchParams.get("Query"), topic);
        calls++;
        return Response.json({
          Code: 0,
          Data: {
            Items: [
              {
                Title: "<em>薄荷</em>浇水",
                AuthorName: "样例作者",
                ContentText: "<em>观察盆土</em>再浇水。",
                Url: "https://www.zhihu.com/question/1/answer/2",
              },
            ],
          },
        });
      });
    }
    const ask = "帮我在知乎上查一下" + topic + "？";
    await send(ask);
    let rows;
    for (let i = 0; i < 160; i++) {
      const snap = (await run("window.treehole.command('snapshot')")).data.chat;
      if (!snap.busy && snap.messages.some((m) => m.content === ask)) {
        rows = snap.messages.at(-1).sources;
        assert.ok(rows?.length, snap.messages.at(-1).content);
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(rows?.length && rows.length <= 3);
    if (!live) assert.equal(calls, 1);
    assert.equal(
      (
        await main.webContents.executeJavaScript(
          "window.treehole.command('snapshot')",
        )
      ).data.chat.messages.length,
      0,
    );
    assert.equal(
      (
        await run(
          "window.treehole.command('chat-zhihu-open','https://example.org')",
        )
      ).ok,
      false,
    );
    const cards = await run(
      "Array.from(document.querySelectorAll('.zhihu-source'),el=>el.textContent)",
    );
    assert.equal(cards.length, rows.length);
    assert.ok(cards[0].includes(rows[0].author) && !cards[0].includes("<em>"));
    shell.openExternal = async (url) => {
      opened = url;
    };
    await run("document.querySelector('.zhihu-source button').click()");
    for (let i = 0; i < 50 && !opened; i++)
      await new Promise((r) => setTimeout(r, 30));
    assert.equal(opened, rows[0].url);
    assert.equal(
      (
        await main.webContents.executeJavaScript(
          "window.treehole.command('chat-zhihu-open'," +
            JSON.stringify(opened) +
            ")",
        )
      ).ok,
      false,
    );
    await run("window.treehole.command('chat-clear')");
    assert.equal(
      (
        await run(
          "window.treehole.command('chat-zhihu-open'," +
            JSON.stringify(opened) +
            ")",
        )
      ).ok,
      false,
    );
    console.log(
      (live ? "Live" : "Fixture") +
        " Zhihu chat: " +
        rows.length +
        " sources; first: " +
        rows[0].title +
        " / " +
        rows[0].author,
    );
  } finally {
    shell.openExternal = open;
    if (!live) {
      protocol.unhandle("https");
      if (oldSecret === undefined)
        delete process.env.WENWEN_ZHIHU_ACCESS_SECRET;
      else process.env.WENWEN_ZHIHU_ACCESS_SECRET = oldSecret;
    }
  }
};
