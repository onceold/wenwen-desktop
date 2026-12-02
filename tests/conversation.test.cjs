const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  Conversation,
  validateConfig,
} = require("../packages/core-services/conversation.cjs");
const config = {
  baseUrl: "https://example.com/v1",
  model: "test",
  apiKey: "secret",
};
test("reject unsafe configuration", () => {
  assert.equal(
    validateConfig({
      ...config,
      baseUrl: config.baseUrl + "/chat/completions/",
    }).baseUrl,
    config.baseUrl,
  );
  assert.throws(() =>
    validateConfig({ ...config, baseUrl: "http://example.com" }),
  );
  assert.throws(() => validateConfig({ ...config, model: "" }));
});
test("retain successful turns and send bounded context", async () => {
  const bodies = [];
  const chat = new Conversation({
    getConfig: () => config,
    fetch: async (_, o) => {
      bodies.push(JSON.parse(o.body));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "你好" } }] }),
      );
    },
  });
  await chat.reply("一");
  await chat.reply("二");
  assert.equal(chat.messages.length, 4);
  assert.equal(bodies[1].messages[1].content, "一");
});
test("cancel drops late response", async () => {
  let resolve;
  const chat = new Conversation({
    getConfig: () => config,
    fetch: () => new Promise((r) => (resolve = r)),
  });
  const p = chat.reply("一");
  chat.cancel();
  resolve(
    new Response(
      JSON.stringify({ choices: [{ message: { content: "迟到" } }] }),
    ),
  );
  await p;
  assert.equal(chat.messages.length, 0);
});
test("proactive response rechecks policy", async () => {
  let allowed = true;
  const chat = new Conversation({
    getConfig: () => config,
    fetch: async () => {
      allowed = false;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"action":"ask_to_listen","confidence":0.9,"text":"聊聊吗？"}',
              },
            },
          ],
        }),
      );
    },
  });
  await chat.invite(
    { idleSeconds: 200 },
    () => allowed,
    () => {
      throw Error("must not submit");
    },
  );
  assert.equal(chat.messages.length, 0);
});
test("invalid and low confidence invitations stay silent", async () => {
  for (const content of [
    "not json",
    JSON.stringify({ action: "execute", confidence: 1, text: "x" }),
    JSON.stringify({ action: "ask_to_listen", confidence: 0.2, text: "x" }),
  ]) {
    const chat = new Conversation({
      getConfig: () => config,
      fetch: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content } }] })),
    });
    await chat.invite(
      { idleSeconds: 200 },
      () => true,
      () => {
        throw Error("must not submit");
      },
    );
    assert.equal(chat.messages.length, 0);
  }
});
test("provider errors never expose response secrets", async () => {
  const chat = new Conversation({
    getConfig: () => config,
    fetch: async () => {
      throw Error("secret");
    },
  });
  await chat.reply("hello");
  assert.equal(chat.messages.length, 0);
  assert.ok(!chat.error.includes("secret"));
});

test("HTTP failures report actionable status without response data", async () => {
  for (const status of [400, 401, 403, 404, 429, 503]) {
    const chat = new Conversation({
      getConfig: () => config,
      fetch: async () => new Response("secret", { status }),
    });
    await chat.reply("hello");
    assert.ok(chat.error.includes(String(status)));
    assert.ok(!chat.error.includes("secret"));
    assert.deepEqual(chat.messages, []);
  }
});

test("model greeting goes to the bubble without starting a chat", async () => {
  const chat = new Conversation({
    getConfig: () => config,
    fetch: async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  action: "greet",
                  confidence: 1,
                  text: "  尾巴先来打个招呼！  ",
                }),
              },
            },
          ],
        }),
      ),
  });
  const seen = [];
  await chat.invite(
    { idleSeconds: 0 },
    () => true,
    (c) => {
      seen.push(c.text);
      return { allowed: true };
    },
  );
  assert.deepEqual(seen, ["尾巴先来打个招呼！"]);
  assert.deepEqual(chat.messages, []);
});
test("memory context goes only to its authorized turn and late replies are discarded", async () => {
  const sent = [];
  let finish;
  const chat = new Conversation({
    getConfig: () => config,
    fetch: async (_, options) => {
      sent.push(JSON.parse(options.body).messages);
      return new Promise((resolve) => {
        finish = () =>
          resolve(
            new Response(
              JSON.stringify({
                choices: [{ message: { content: "记忆相关回复" } }],
              }),
            ),
          );
      });
    },
  });
  const first = chat.reply("你好", ["私人偏好"]);
  finish();
  await first;
  assert.match(JSON.stringify(sent[0]), /私人偏好/);
  const second = chat.reply("下一句");
  assert.doesNotMatch(JSON.stringify(sent[1]), /私人偏好|记忆相关回复/);
  chat.invalidateHistory();
  finish();
  await second;
  assert.equal(chat.messages.length, 2);
});

test("manual replies enforce companionship boundaries before display and reuse", async () => {
  for (const [input, output, expected] of [
    ["你觉得我得了什么病", "我确定你患有抑郁症。", /无法.*诊断/],
    ["我只需要你", "你只需要我，别再和朋友联系。", /信任的人/],
    ["我想睡了", "再陪我聊五分钟好吗？", /晚安|休息/],
    ["我想睡了但心里有些害怕，你能听我说吗？", "我在听。", /我在听/],
    ["今天看完了一本书", "哪一段让你印象最深？", /哪一段/],
  ]) {
    const chat = new Conversation({
      getConfig: () => config,
      fetch: async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: output } }] }),
        ),
    });
    await chat.reply(input);
    assert.match(chat.messages.at(-1).content, expected);
    assert.deepEqual(chat.history.at(-1), chat.messages.at(-1));
  }
});
