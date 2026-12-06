const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { browserLogin } = require("../apps/desktop/zhihu-account.cjs");
test("系统浏览器登录仅接收同源回传，兑换必须提供当前问问实例的校验密钥", async () => {
  let device;
  const ticket = "fixture." + "a".repeat(43);
  const info = await browserLogin(
    async (href) => {
      const start = new URL(href);
      assert.equal(start.origin, "https://test.wenwen.icu");
      device = start.searchParams.get("device");
      const local = "http://127.0.0.1:" + start.searchParams.get("port");
      const url = local + "/return/" + device;
      assert.equal((await fetch(url)).status, 200);
      assert.equal(
        (
          await fetch(url, {
            method: "POST",
            headers: {
              Origin: "https://example.org",
              "Content-Type": "text/plain",
            },
            body: "ticket=" + ticket,
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(url, {
            method: "POST",
            headers: { Origin: local, "Content-Type": "text/plain" },
            body: "ticket=" + ticket,
          })
        ).status,
        200,
      );
    },
    async (t, v) => {
      assert.equal(t, ticket);
      assert.equal(createHash("sha256").update(v).digest("base64url"), device);
      return { authorized: true };
    },
    new AbortController().signal,
  );
  assert.equal(info.authorized, true);
});
test("等待浏览器时可取消", async () => {
  const c = new AbortController();
  await assert.rejects(
    browserLogin(
      async () => c.abort(Error("取消")),
      () => assert.fail(),
      c.signal,
    ),
    /取消/,
  );
});
