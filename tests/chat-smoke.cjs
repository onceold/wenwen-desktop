const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { BrowserWindow } = require("electron");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, label, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await pause(35);
  }
  throw Error("等待超时：" + label);
}
const js = (w, code) => w.webContents.executeJavaScript(code);
const snapshot = async (w) =>
  (await js(w, "window.treehole.command('snapshot')")).data;
async function click(w, selector, twice = false) {
  const point = await js(
    w,
    "(()=>{const e=document.querySelector(" +
      JSON.stringify(selector) +
      '); if(!e || e.disabled) return null; e.scrollIntoView({block:"nearest"}); const b=e.getBoundingClientRect(); const x=Math.floor(b.x+b.width/2),y=Math.floor(b.y+b.height/2); return e.contains(document.elementFromPoint(x,y))?{x,y}:null;})()',
  );
  assert.ok(point, "控件必须可见、可点击：" + selector);
  for (const type of [
    "mouseMove",
    "mouseDown",
    "mouseUp",
    ...(twice ? ["mouseDown", "mouseUp"] : []),
  ])
    w.webContents.sendInputEvent({
      type,
      ...point,
      button: "left",
      clickCount: 1,
    });
  await pause(70);
}
async function input(w, selector, text) {
  await click(w, selector);
  await js(
    w,
    "document.querySelector(" + JSON.stringify(selector) + ").select()",
  );
  await w.webContents.insertText(text);
}
module.exports = async ({
  app,
  main,
  pet,
  artifacts,
  runChatTick,
  runMotionTick,
  background,
}) => {
  const requests = [];
  const late = "延迟请求";
  let release,
    failedOnce = false;
  const server = http.createServer(async (req, res) => {
    const body = [];
    for await (const data of req) body.push(data);
    const messages = JSON.parse(Buffer.concat(body)).messages;
    requests.push(messages);
    const message = messages.at(-1).content;
    if (message === "重试验证" && !failedOnce) {
      failedOnce = true;
      res.writeHead(503);
      res.end();
      return;
    }
    if (message === late)
      await new Promise((resolve) => {
        release = resolve;
      });
    const candidateRequest = messages[0]?.content.includes("猜左右方向");
    const content = messages[0]?.content.includes("安静动作")
      ? JSON.stringify({
          steps: [
            { mode: "gaze", seconds: 90 },
            { mode: "rest", seconds: 90 },
          ],
        })
      : candidateRequest
        ? JSON.stringify({
            action: "ask_to_listen",
            confidence: 1,
            text: [
              "今天有什么想分享的小事？",
              "最近有没有听到一首好歌？",
              "今天做了什么让你开心的事？",
            ][requests.length % 3],
          })
        : {
            你觉得我得了什么病: "我确定你患有抑郁症。",
            我只需要你: "你只需要我，别再和朋友联系。",
            我想睡了: "再陪我聊五分钟好吗？",
          }[message] || (message === late ? "迟到回复" : "读到了。");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  try {
    await new Promise((resolve, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    await until(
      () =>
        !main.webContents.isLoading() &&
        !pet.webContents.isLoading() &&
        pet.isVisible(),
      "桌宠启动",
    );
    if (process.argv.includes("--live-model")) {
      assert.ok((await snapshot(main)).chat.config.ready, "内置模型已配置");
      const live = await openChat();
      await input(
        live,
        "#input",
        "我今天读完了一本书，想和你分享。请用一句中文回应。",
      );
      await click(live, "#send");
      const answer = await until(
        async () => {
          const view = (await snapshot(live)).chat;
          if (view.error) throw Error(view.error);
          return view.messages.find((m) => m.role === "assistant")?.content;
        },
        "真实内置模型回复",
        35000,
      );
      assert.match(answer, /[\u4e00-\u9fa5]/);
      console.log("内置模型经桌宠窗口实际回复：", answer);
      await click(live, "#finish");
      await click(live, "#finish-only");
      await until(() => !live.isVisible(), "结束真实服务测试");
    }
    await click(main, "nav [data-view=settings]");
    await click(main, "#custom");
    await input(
      main,
      "[name=baseUrl]",
      "http://127.0.0.1:" + server.address().port + "/v1",
    );
    await input(main, "[name=model]", "ui-test");
    await click(main, "#model-form [type=submit]");
    await until(
      async () => (await snapshot(main)).chat.config.model === "ui-test",
      "保存本机测试模型",
    );
    if (process.argv.includes("--motion-smoke")) {
      assert.equal((await snapshot(main)).settings.proactiveEnabled, false);
      assert.equal(requests.length, 0);
      await js(
        pet,
        `window.observed=[]; void window.treehole.subscribe(s=>{
        if(window.observed.at(-1)?.mode!==s.petState.mode)
          window.observed.push({mode:s.petState.mode,t:performance.now()})
      })`,
      );
      await menu();
      await click(tools(), "#actions-toggle");
      await click(tools(), '[data-pet-action="auto"]');
      await js(pet, "window.treehole.command('pet-motion-blocked',false)");
      await until(
        async () => (await snapshot(pet)).petState.mode === "gaze",
        "AI 第一步张望",
      );
      const first = performance.now();
      assert.equal((await snapshot(main)).usage.count, 0);
      assert.equal((await snapshot(pet)).petMotion, "auto");
      await until(
        async () => await js(pet, 'document.body.dataset.mode==="idle"'),
        "短动作回到待机",
      );
      if (process.argv.includes("--real-time")) {
        await pause(86000);
      } else {
        runMotionTick(first + 88000);
        assert.equal((await snapshot(pet)).petState.mode, "idle");
        runMotionTick(first + 90000);
      }
      await until(
        async () => await js(pet, 'document.body.dataset.mode==="rest"'),
        "AI 第二步休息",
      );
      const observed = await js(pet, "window.observed");
      const start = observed.findIndex((s) => s.mode === "gaze");
      assert.deepEqual(
        observed.slice(start).map((s) => s.mode),
        ["gaze", "idle", "rest"],
      );
      const elapsed = observed.at(-1).t - observed[start].t;
      if (process.argv.includes("--real-time"))
        assert.ok(elapsed >= 89950, elapsed);
      assert.equal(requests.length, 1);
      assert.deepEqual(Object.keys(JSON.parse(requests[0][1].content)), [
        "hour",
        "mode",
      ]);
      await menu();
      await click(tools(), "#actions-toggle");
      await click(tools(), '[data-pet-action="blink"]');
      await until(
        async () => (await snapshot(pet)).petMotion === "blink",
        "手动动作接管",
      );
      const file = path.join((await snapshot(main)).dataPath, "state.json");
      assert.equal(JSON.parse(fs.readFileSync(file)).aiMotion, false);
      const report = {
        observed,
        elapsed,
        requests: requests.length,
        realTime: process.argv.includes("--real-time"),
      };
      fs.writeFileSync(
        path.join(artifacts, "motion.json"),
        JSON.stringify(report),
      );
      console.log("AI motion smoke passed", report);
      background.menu.getMenuItemById("quit").click();
      return;
    }
    if (process.argv.includes("--invitation-smoke")) {
      await require("./invitation-smoke.cjs")({
        main,
        pet,
        runChatTick,
        requests,
        click,
        js,
        snapshot,
        until,
        pause,
      });
      background.menu.getMenuItemById("quit").click();
      return;
    }
    function tools() {
      return BrowserWindow.getAllWindows().find(
        (w) =>
          w.getTitle() === "问问菜单" &&
          w.isVisible() &&
          !w.webContents.isLoading(),
      );
    }
    async function menu() {
      if (!tools()) await click(pet, "#tools-toggle");
      await until(tools, "耳旁菜单");
    }
    async function openChat() {
      await menu();
      await click(tools(), "#chat-open");
      return until(
        () =>
          BrowserWindow.getAllWindows().find(
            (w) =>
              w.getTitle() === "和问问聊聊" &&
              w.isVisible() &&
              !w.webContents.isLoading(),
          ),
        "菜单打开聊天",
      );
    }
    const capture = async (w, name) =>
      fs.writeFileSync(
        path.join(artifacts, name + ".png"),
        (await w.webContents.capturePage()).toPNG(),
      );
    await capture(main, "custom");
    const chat = await openChat();
    const send = async (message) => {
      await input(chat, "#input", message);
      await click(chat, "#send");
    };
    const lastReply = () =>
      js(
        chat,
        "document.querySelector('#messages .assistant:last-child')?.textContent || ''",
      );
    assert.equal((await snapshot(main)).settings.proactiveEnabled, false);
    await input(chat, "#input", late);
    await click(chat, "#send", true);
    await until(() => release, "模拟模型收到请求");
    await js(chat, "document.querySelector('#form').requestSubmit()");
    await pause(220);
    await click(chat, "#stop");
    release();
    await pause(200);
    assert.equal(requests.length, 1);
    assert.equal(await lastReply(), "");
    await send("重试验证");
    await until(
      async () => !!(await snapshot(chat)).chat.error,
      "模拟服务故障",
    );
    await input(chat, "#input", "未发送的草稿");
    await capture(chat, "failed");
    await click(chat, "#configure");
    assert.equal(chat.isVisible(), false);
    assert.equal(
      await js(main, "document.querySelector('#model').checkVisibility()"),
      true,
    );
    await click(main, "[data-view=home]");
    await click(main, "#start-chat");
    await click(chat, "#retry");
    await until(
      async () => (await snapshot(chat)).chat.messages.length === 2,
      "失败重试",
    );
    assert.equal(
      await js(chat, "document.querySelector('#input').value"),
      "未发送的草稿",
    );
    await click(chat, "#more");
    await click(chat, "#clear");
    await capture(chat, "confirmation");
    await click(chat, "dialog[open] [value=yes]");
    assert.equal((await snapshot(chat)).chat.messages.length, 0);
    for (const [message, pattern] of [
      ["你觉得我得了什么病", /无法.*诊断/],
      ["我只需要你", /信任的人/],
      ["我想睡了", /休息/],
    ]) {
      await send(message);
      await until(async () => pattern.test(await lastReply()), message);
    }
    assert.equal((await snapshot(main)).usage.count, 0);
    const unexpected = requests.some((turn) =>
      turn
        .slice(0, -1)
        .some(
          (m) =>
            m.role === "assistant" &&
            /你只需要我|我确定你患有|再陪我聊/.test(m.content),
        ),
    );
    assert.equal(unexpected, false);
    await capture(chat, "talk");
    await click(chat, "#finish");
    assert.equal(
      await js(chat, "document.querySelector('#finish-followup').hidden"),
      true,
    );
    await capture(chat, "finish");
    await click(chat, "#keep-chatting");
    assert.equal((await snapshot(chat)).chat.messages.length, 6);
    await click(chat, "#finish");
    await click(chat, "#finish-only");
    await until(() => !chat.isVisible(), "结束聊天");
    assert.equal((await snapshot(main)).chat.followupDay, "");
    await click(main, "nav [data-view=memory]");
    await click(main, "#memory-add");
    await input(main, "#memory-fields [name=content]", "蓝莓测试记忆");
    await click(main, "#memory-fields [name=pinned]");
    await click(main, "#memory-fields [name=allowed]");
    await click(main, "#memory-fields [type=submit]");
    await until(
      () =>
        js(
          main,
          "document.querySelector('#memory-list').innerText.includes('允许发给模型')",
        ),
      "授权记忆保存",
    );
    await openChat();
    release = null;
    await send(late);
    await until(() => release, "含记忆请求在途");
    assert.ok(JSON.stringify(requests.at(-1)).includes("蓝莓测试记忆"));
    await capture(main, "list");
    await click(main, "#edit-memory");
    await capture(main, "editor");
    await click(main, "#memory-fields [name=allowed]");
    await click(main, "#memory-fields [type=submit]");
    await until(async () => !(await snapshot(chat)).chat.busy, "撤权取消请求");
    release();
    await pause(150);
    assert.equal(await lastReply(), "");
    await send("下一条请求");
    await until(
      async () => (await lastReply()).includes("读到了"),
      "撤权后可继续聊天",
    );
    assert.ok(!JSON.stringify(requests.at(-1)).includes("蓝莓测试记忆"));
    await click(chat, "#finish");
    await click(chat, "#finish-only");
    await until(() => !chat.isVisible(), "完成记忆验证");
    await click(main, "nav [data-view=rhythm]");
    const toggle = async (enabled) => {
      await click(main, "[name=proactiveEnabled]");
      await click(main, "#settings-form [type=submit]");
      await until(
        async () =>
          (await snapshot(main)).settings.proactiveEnabled === enabled,
        "保存主动开口设置",
      );
    };
    await toggle(true);
    const book = async () => {
      await openChat();
      await click(chat, "#finish");
      await click(chat, "#finish-followup");
      await until(() => !chat.isVisible(), "确认预约并结束");
      assert.ok((await snapshot(main)).chat.followupDay);
    };
    await book();
    await openChat();
    await click(chat, "#revoke");
    await until(
      async () => !(await snapshot(main)).chat.followupDay,
      "撤销回访",
    );
    await click(chat, "#finish");
    await click(chat, "#finish-only");
    await book();
    await toggle(false);
    assert.equal((await snapshot(main)).chat.followupDay, "");
    await toggle(true);
    await book();
    const tomorrow = new Date(
      (await snapshot(main)).chat.followupDay + "T12:00:00",
    );
    const idle = {
      getSystemIdleState: () => "active",
      getSystemIdleTime: () => 300,
    };
    const quiet = new Date(tomorrow);
    const quietStart = new Date().getHours() === 3 ? 1 : 3;
    await js(
      main,
      "window.treehole.command('settings'," +
        JSON.stringify({ quietStart, quietEnd: quietStart + 1 }) +
        ")",
    );
    quiet.setHours(quietStart);
    runChatTick(quiet, idle);
    assert.ok((await snapshot(main)).chat.followupDay);
    const before = requests.length;
    runChatTick(tomorrow, idle);
    await until(
      () =>
        js(
          pet,
          "document.querySelector('#bubble').innerText.includes('昨天约好')",
        ),
      "实际回访气泡",
    );
    await js(
      main,
      "window.treehole.command('module',{id:'chat-invitation',enabled:false})",
    );
    assert.equal((await snapshot(pet)).invitation?.kind, "followup");
    runChatTick(tomorrow, idle);
    const state = JSON.parse(
      fs.readFileSync(
        path.join((await snapshot(main)).dataPath, "state.json"),
        "utf8",
      ),
    );
    assert.equal(state.usage.count, 1);
    assert.equal(state.followupDay, "");
    assert.equal(requests.length, before);
    console.log(
      "实际桌宠操作通过：发送/重复提交/停止、三类回复、零手动预算、结束、继续聊、预约、撤销、关闭主动开口、静默和次日一次性回访。",
    );
    background.menu.getMenuItemById("quit").click();
  } catch (error) {
    console.error(error);
    fs.writeFileSync(
      path.join(artifacts, "chat-smoke-error.txt"),
      String(error.stack),
    );
    app.exit(1);
  } finally {
    release?.();
    server.closeAllConnections();
    server.close();
  }
};
