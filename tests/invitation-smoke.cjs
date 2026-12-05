const assert = require("node:assert/strict");
const { BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
module.exports = async ({
  main,
  pet,
  runChatTick,
  requests,
  click,
  js,
  snapshot,
  until,
  pause,
}) => {
  async function command(w, name, payload) {
    const reply = await js(
      w,
      "window.treehole.command(" +
        JSON.stringify(name) +
        "," +
        JSON.stringify(payload) +
        ")",
    );
    assert.ok(reply.ok, reply.error?.message);
    return reply.data;
  }
  const data = (await snapshot(main)).dataPath;
  const usage = () =>
    JSON.parse(fs.readFileSync(path.join(data, "state.json"), "utf8")).usage;
  const idle = {
    getSystemIdleState: () => "active",
    getSystemIdleTime: () => 60,
  };
  const clock = new Date();
  clock.setDate(clock.getDate() + 1);
  clock.setHours(12, 0, 0, 0);
  async function tick() {
    clock.setMinutes(clock.getMinutes() + 6);
    await runChatTick(clock, idle, () => clock);
    await pause(90);
  }
  // A fixed posture keeps the companion still during pointer input.
  await command(pet, "pet-mode", "idle");
  await command(main, "settings", {
    proactiveEnabled: true,
    quietStart: new Date().getHours() === 1 ? 3 : 1,
    quietEnd: new Date().getHours() === 1 ? 4 : 2,
  });
  const toggle = (enabled) =>
    command(main, "module", { id: "chat-invitation", enabled });
  await toggle(false);
  await tick();
  assert.equal((await snapshot(pet)).invitation, null);
  assert.equal(usage().count, 0);
  assert.ok(!requests.at(-1)[0].content.includes("ask_to_listen"));
  await toggle(true);
  clock.setMinutes(clock.getMinutes() + 6);
  const inFlight = runChatTick(clock, idle, () => clock);
  idle.getSystemIdleState = () => "locked";
  await inFlight;
  assert.equal((await snapshot(pet)).invitation, null);
  assert.equal(usage().count, 0);
  idle.getSystemIdleState = () => "active";
  const focused = BrowserWindow.getFocusedWindow();
  await tick();
  const first = await snapshot(pet);
  assert.ok(first.invitation);
  assert.ok(
    await js(
      pet,
      "document.querySelector('#bubble').getBoundingClientRect().left > document.querySelector('#tools-toggle').getBoundingClientRect().right",
    ),
    "邀请气泡应避开耳旁菜单",
  );
  assert.equal(BrowserWindow.getFocusedWindow(), focused);
  const chatView = () =>
    BrowserWindow.getAllWindows().find(
      (w) => w.getTitle() === "和问问聊聊" && w.isVisible(),
    );
  assert.equal(chatView(), undefined);
  fs.writeFileSync(
    path.join(data, "invitation.png"),
    (await pet.webContents.capturePage()).toPNG(),
  );
  await click(pet, '[data-invite="accept"]', true);
  const chat = await until(() => {
    const w = chatView();
    return w && !w.webContents.isLoading() && w;
  }, "接受邀请打开聊天窗");
  await command(pet, "invitation-respond", {
    id: first.invitation.id,
    choice: "accept",
  });
  assert.deepEqual((await snapshot(chat)).chat.messages, [
    { role: "assistant", content: first.bubble },
  ]);
  await command(chat, "chat-send", "有，我刚读完一本书。");
  await until(
    async () => (await snapshot(chat)).chat.messages.length === 3,
    "回复邀请",
  );
  assert.equal(requests.at(-1).at(-2).content, first.bubble);
  await command(chat, "chat-finish", "finish");
  await tick();
  await click(pet, '[data-invite="decline"]');
  assert.equal((await snapshot(pet)).invitation, null);
  assert.deepEqual((await snapshot(chat)).chat.messages, []);
  assert.equal(usage().ignored, 0);
  await tick();
  const pending = (await snapshot(pet)).invitation;
  assert.ok(pending);
  await toggle(false);
  await command(pet, "invitation-respond", {
    id: pending.id,
    choice: "accept",
  });
  assert.equal(chatView(), undefined);
  await toggle(true);
  await tick();
  assert.ok((await snapshot(pet)).invitation);
  await command(main, "pet", false);
  await command(main, "pet", true);
  assert.equal((await snapshot(pet)).invitation, null);
  await command(pet, "pet-mode", "idle");
  await tick();
  assert.ok((await snapshot(pet)).invitation);
  await command(main, "settings", { proactiveEnabled: false });
  assert.equal((await snapshot(pet)).invitation, null);
  await command(main, "settings", { proactiveEnabled: true });
  await tick();
  assert.ok((await snapshot(pet)).invitation);
  await command(pet, "chat-open");
  assert.equal((await snapshot(pet)).invitation, null);
  assert.deepEqual((await snapshot(chat)).chat.messages, []);
  await command(chat, "chat-finish", "finish");
  await command(pet, "voice-open");
  const beforeVoice = requests.length;
  await tick();
  assert.equal(requests.length, beforeVoice);
  await command(pet, "voice-cancel");
  await tick();
  await command(pet, "show-main");
  assert.ok(main.isVisible());
  main.webContents.focus();
  await js(main, "document.querySelector('[data-invite=decline]').focus()");
  await pause(8200);
  assert.ok((await snapshot(main)).invitation, "键盘焦点应保留邀请");
  assert.equal(
    await js(main, "document.activeElement.dataset.invite"),
    "decline",
  );
  for (const type of ["keyDown", "char", "keyUp"])
    main.webContents.sendInputEvent({ type, keyCode: "Enter" });
  await until(async () => !(await snapshot(main)).invitation, "键盘回应");
  assert.equal(usage().ignored, 0);
  for (let i = 1; i <= 2; i++) {
    await tick();
    assert.ok((await snapshot(pet)).invitation);
    // Put the pointer outside either invitation before waiting for natural expiry.
    for (const w of [main, pet])
      w.webContents.sendInputEvent({ type: "mouseMove", x: 2, y: 2 });
    await until(
      async () => !(await snapshot(pet)).invitation && usage().ignored === i,
      "一次自然忽略",
      14000,
    );
  }
  await command(pet, "chat-open");
  await command(chat, "chat-send", "现在我想自己聊聊。");
  await until(
    async () => (await snapshot(chat)).chat.messages.length === 2,
    "当天暂停后手动聊天",
  );
  await command(chat, "chat-finish", "finish");
  assert.equal(usage().ignored, 2);
  const count = usage().count;
  const requestCount = requests.length;
  await tick();
  assert.equal(requests.length, requestCount);
  assert.equal(usage().count, count);
  const { Store, checkAction } = require("../packages/core-services/index.cjs");
  const reloaded = new Store(data);
  assert.equal(reloaded.state.usage.ignored, 2);
  assert.equal(
    checkAction(
      reloaded.state,
      { action: "ask_to_listen", confidence: 1 },
      clock,
    ).allowed,
    false,
  );
  console.log(
    "邀请桌面验收通过：启停、焦点、接受后接话、拒绝、过期按钮、两次自然忽略及当日暂停。",
  );
};
