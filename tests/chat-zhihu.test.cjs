const assert = require("node:assert/strict");
const { test } = require("node:test");
const { zhihuIntent } = require("../packages/core-services/zhihu-intent.cjs");
const { Conversation } = require("../packages/core-services/conversation.cjs");

test("聊天中从明确的知乎检索请求提取本次主题", () => {
  for (const q of [
    "问问，帮我在知乎上搜一下阳台薄荷怎么养？",
    "知乎搜索：阳台薄荷怎么养",
    "阳台薄荷怎么养，知乎上怎么说？",
    "知乎上关于阳台薄荷怎么养有哪些回答？",
    "帮我查一下知乎上关于阳台薄荷怎么养的回答",
    "知乎上，阳台薄荷怎么养？",
  ])
    assert.deepEqual(zhihuIntent(q), { topic: "阳台薄荷怎么养" });
  for (const text of [
    "知乎上看到一篇文章",
    "今天逛了知乎",
    "不要去知乎搜阳台薄荷怎么养",
    "知乎是什么？",
    "你平常用知乎吗？",
    "推荐本书",
  ])
    assert.equal(zhihuIntent(text), null);
});
test("缺主题、带隐私与危机的请求均不交给检索服务", () => {
  for (const text of [
    "帮我查一下知乎",
    "知乎搜：我的手机号13800138000",
    "知乎搜：我叫李明，我家门牌号是多少",
    "知乎搜：我想自杀怎么办",
  ])
    assert.ok(zhihuIntent(text).notice);
});
test("检索可独立于模型，保留可验证的来源，清空后链接失效", async () => {
  const source = {
    title: "薄荷",
    source: "知乎",
    author: "测试",
    url: "https://www.zhihu.com/question/1",
    sourceExcerpt: "开窗。",
  };
  let query;
  const chat = new Conversation({
    searchZhihu: async (r) => {
      query = r;
      return [source];
    },
  });
  await chat.replyZhihu("知乎搜薄荷", { topic: "薄荷" });
  assert.deepEqual(Object.keys(query).sort(), ["limit", "signal", "topic"]);
  assert.equal(query.topic, "薄荷");
  assert.equal(chat.messages[0].role, "user");
  assert.deepEqual(chat.messages[1].sources, [source]);
  assert.equal(chat.hasSource(source.url), true);
  assert.equal(chat.hasSource("https://example.org"), false);
  assert.deepEqual(chat.history, []);
  chat.clear();
  assert.equal(chat.hasSource(source.url), false);
});
test("停止后丢弃迟到结果，过期请求不会清除新请求状态", async () => {
  const old = Promise.withResolvers(),
    next = Promise.withResolvers();
  let requests = 0;
  const chat = new Conversation({
    searchZhihu: () => (++requests === 1 ? old.promise : next.promise),
  });
  const first = chat.replyZhihu("知乎搜园艺", { topic: "园艺" });
  chat.cancel();
  const second = chat.replyZhihu("知乎搜烹饪", { topic: "烹饪" });
  old.resolve([]);
  await first;
  assert.ok(chat.controller);
  next.resolve([]);
  await second;
  assert.match(chat.messages.at(-1).content, /没有/);
  assert.equal(chat.messages.filter((x) => x.role === "assistant").length, 1);
});
test("检索错误在聊天内说明，隐私和危机分流不发请求", async () => {
  let calls = 0;
  const chat = new Conversation({
    searchZhihu: async () => {
      calls++;
      throw Object.assign(Error("知乎检索额度已用完"), {
        code: "QUOTA_EXHAUSTED",
      });
    },
  });
  await chat.replyZhihu("知乎搜盆栽", { topic: "盆栽" });
  assert.match(chat.messages.at(-1).content, /额度/);
  await chat.replyZhihu(
    "知乎搜我的手机号13800138000",
    zhihuIntent("知乎搜我的手机号13800138000"),
  );
  chat.messages.push({ role: "user", content: "我现在不想活了" });
  await chat.replyZhihu("知乎搜方法", { topic: "方法" });
  assert.equal(calls, 1);
  assert.match(chat.messages.at(-1).content, /身边/);
});
