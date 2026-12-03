const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  createZhihuSearch,
} = require("../packages/core-services/zhihu-search.cjs");
const input = (signal = new AbortController().signal) => ({
  topic: "阳台薄荷怎么养",
  limit: 1,
  signal,
});
const reply = (Code, Data, status = 200) =>
  Response.json({ Code, Data }, { status });
const configured = (fetch, options) =>
  createZhihuSearch({ getAccessSecret: () => "fixture", fetch, ...options });

test("未配置、无效主题、预取消均不出网", async () => {
  let calls = 0;
  const search = configured(() => calls++, { getAccessSecret: () => "" });
  await assert.rejects(search(input()), { code: "NOT_CONFIGURED" });
  await assert.rejects(search({ ...input(), topic: "" }), TypeError);
  await assert.rejects(search(input(AbortSignal.abort())), {
    name: "AbortError",
  });
  assert.equal(calls, 0);
});
test("固定知乎接口收到最小查询与主体鉴权，输出来源契约", async () => {
  const search = configured((url, options) => {
    assert.equal(
      url.origin + url.pathname,
      "https://developer.zhihu.com/api/v1/content/zhihu_search",
    );
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      Query: input().topic,
      Count: "1",
    });
    assert.equal(options.headers.Authorization, "Bearer fixture");
    assert.match(options.headers["X-Request-Timestamp"], /^\d{10}$/);
    assert.equal(options.redirect, "error");
    return reply(0, {
      Items: [
        {
          Title: "离线文章",
          AuthorName: "样例作者",
          Url: "https://zhuanlan.zhihu.com/p/456",
          ContentText: "来源摘要",
        },
      ],
    });
  });
  assert.equal((await search(input()))[0].sourceExcerpt, "来源摘要");
});
test("鉴权与异常响应可区分，错误不包含提供方正文", async () => {
  for (const [response, code] of [
    [reply(20001), "AUTH_FAILED"],
    [new Response("", { status: 401 }), "AUTH_FAILED"],
    [reply(0, {}), "INVALID_RESPONSE"],
    [reply(90001), "UNAVAILABLE"],
  ]) {
    await assert.rejects(configured(() => response)(input()), { code });
  }
});
test("限频后只查本站搜索额度，耗尽与限频分别返回并停止连点", async () => {
  for (const [remaining, code] of [
    [0, "QUOTA_EXHAUSTED"],
    [2, "RATE_LIMITED"],
  ]) {
    let calls = 0;
    const search = configured((url) => {
      if (++calls === 1) return reply(30001);
      assert.equal(
        url.href,
        "https://developer.zhihu.com/api/v1/quota?APIIDs=zhihu_search",
      );
      return reply(0, [{ APIID: "zhihu_search", RemainingQuota: remaining }]);
    });
    await assert.rejects(search(input()), { code });
    await assert.rejects(search(input()), { code });
    assert.equal(calls, 2);
  }
});
test(
  "超时或手动停止可结束在途请求，再次检索可以成功",
  { timeout: 2000 },
  async () => {
    for (const cancel of [true, false]) {
      const controller = new AbortController();
      let calls = 0;
      const search = configured(
        (_url, { signal }) => {
          if (++calls === 2) return reply(0, { Items: [] });
          return new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          );
        },
        { timeoutMs: 30 },
      );
      const pending = search(input(controller.signal));
      await assert.rejects(search(input()), { code: "BUSY" });
      if (cancel) controller.abort();
      await assert.rejects(
        pending,
        cancel ? { name: "AbortError" } : { code: "TIMEOUT" },
      );
      assert.deepEqual(await search(input()), []);
    }
  },
);
