const { test } = require("node:test");
const assert = require("node:assert/strict");
const { searchZhihu } = require("../packages/modules/zhihu-search/search.cjs");

const request = (fields = {}) => ({
  topic: "阳台薄荷怎么养",
  limit: 2,
  signal: new AbortController().signal,
  ...fields,
});
const item = {
  Title: "离线样例标题",
  AuthorName: "样例作者",
  ContentText: "来自检索结果的摘要。",
  Url: "https://www.zhihu.com/question/123/answer/456?utm_source=fixture",
};
const batch = (items) => ({ source: "zhihu_search", items });

test("只传递获准的主题、条数和信号，按有效来源计数", async () => {
  const input = request({ topic: "  阳台薄荷怎么养  " });
  const article = { ...item, Url: "https://zhuanlan.zhihu.com/p/456" };
  const before = Date.now();
  const results = await searchZhihu(input, (query) => {
    assert.deepEqual(query, { ...input, topic: "阳台薄荷怎么养" });
    return batch([
      null,
      { ...item, Url: "" },
      { ...item, FullText: "全文", ModelSummary: "模型推断" },
      article,
      item,
    ]);
  });
  assert.equal(results.length, 2);
  const fetchedAt = results[0].fetchedAt;
  assert.ok(
    Date.parse(fetchedAt) >= before && Date.parse(fetchedAt) <= Date.now(),
  );
  assert.deepEqual(results[0], {
    title: item.Title,
    url: item.Url,
    source: "知乎",
    author: item.AuthorName,
    sourceExcerpt: item.ContentText,
    fetchedAt,
  });
  assert.equal(results[1].url, article.Url);
});

test("空列表、缺署名或摘要、非知乎内容链接都不产生候选", async () => {
  const invalid = [
    "",
    "https://zhihu.com.example.org/question/1",
    "https://www.zhihu.com@outside.invalid/question/1",
    "https://me@www.zhihu.com/question/1",
    "http://www.zhihu.com/question/1",
    "https://link.zhihu.com/?target=x",
    "https://www.zhihu.com/search?q=x",
    "https://www.zhihu.com:8443/question/1",
    "javascript:void(0)",
  ];
  for (const rows of [
    [],
    [
      ...invalid.map((Url) => ({ ...item, Url })),
      { ...item, AuthorName: " " },
      { ...item, ContentText: "", ModelSummary: "模型归纳" },
      { ...item, Title: null },
    ],
  ]) {
    assert.deepEqual(await searchZhihu(request(), () => batch(rows)), []);
  }
  assert.deepEqual(
    await searchZhihu(request(), () => ({ source: "unknown", items: [item] })),
    [],
  );
  await assert.rejects(
    searchZhihu(request(), () => batch(null)),
    TypeError,
  );
});

test("拒绝额外上下文和无效参数，预取消时不调用提供方", async () => {
  let calls = 0;
  const provider = () => {
    calls++;
    return batch([item]);
  };
  for (const fields of [
    { topic: " " },
    { topic: "x".repeat(81) },
    { limit: 0 },
    { limit: 11 },
    { limit: 1.5 },
    { signal: {} },
    { history: [] },
  ]) {
    await assert.rejects(searchZhihu(request(fields), provider), TypeError);
  }
  await assert.rejects(
    searchZhihu(request({ signal: AbortSignal.abort() }), provider),
    { name: "AbortError" },
  );
  assert.equal(calls, 0);
});

test("取消立即结束，忽略仍在执行的提供方的迟到结果", async () => {
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const result = searchZhihu(request({ signal: controller.signal }), () => {
    started.resolve();
    return pending.promise;
  });
  await started.promise;
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  pending.resolve(batch([item]));
});
