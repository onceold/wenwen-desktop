const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createGateway } = require("../services/gateway/server.cjs");
const { Conversation } = require("../packages/core-services/conversation.cjs");
test("unlimited daily quotas allow repeated chat and invite requests", async (t) => {
  const gateway = createGateway(
    {
      QUOTA_DB: ":memory:",
      UPSTREAM_API_KEY: "fixture",
      UPSTREAM_MODEL: "fixture",
      DAILY_INVITES: "unlimited",
    },
    async () => Response.json({ choices: [{ message: { content: "ok" } }] }),
  );
  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  t.after(() => gateway.close());
  const id = require("node:crypto").randomUUID();
  for (let i = 0; i < 201; i++) {
    const response = await fetch(
      "http://127.0.0.1:" + gateway.address().port + "/chat/completions",
      {
        method: "POST",
        headers: { "x-wenwen-install": id },
        body: JSON.stringify({
          model: i % 2 ? "wenwen" : "wenwen-invite",
          messages: [{ role: "user", content: "fixture" }],
        }),
      },
    );
    assert.equal(response.status, 200);
    await response.json();
  }
});

test("fresh client chats through a metered gateway without an upstream key", async (t) => {
  const calls = [];
  const gateway = createGateway(
    {
      QUOTA_DB: ":memory:",
      UPSTREAM_API_KEY: "server-only",
      UPSTREAM_MODEL: "pinned",
      DAILY_REQUESTS: "1",
    },
    async (url, options) => {
      calls.push(options);
      return Response.json({ choices: [{ message: { content: "你好" } }] });
    },
  );
  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  t.after(() => gateway.close());
  const baseUrl = "http://127.0.0.1:" + gateway.address().port;
  const chat = new Conversation({
    getConfig: () => ({
      baseUrl,
      model: "wenwen",
      apiKey: "",
      installId: require("node:crypto").randomUUID(),
    }),
  });
  await chat.reply("早上好");
  assert.equal(chat.messages[1].content, "你好");
  assert.equal(calls[0].headers.Authorization, "Bearer server-only");
  assert.equal(JSON.parse(calls[0].body).model, "pinned");
  await chat.reply("再试一次");
  assert.match(chat.error, /额度/);
  assert.equal(calls.length, 1);
  assert.equal(
    (await fetch(baseUrl + "/chat/completions", { method: "POST" })).status,
    403,
  );
});
