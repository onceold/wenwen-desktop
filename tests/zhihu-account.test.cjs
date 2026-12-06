const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRedirectProof } = require("../apps/desktop/zhihu-account.cjs");
test("无 state 时只采用同一授权窗、同一请求的知乎主框架直接重定向", () => {
  const proof = createRedirectProof(7);
  const service = "https://test.wenwen.icu";
  const auth = "https://openapi.zhihu.com/authorize?state=example";
  const callback = service + "/auth/callback?authorization_code=fixture";
  const d = { webContentsId: 7, resourceType: "mainFrame", id: 22 };
  proof.redirect({
    ...d,
    url: service + "/auth/zhihu/start",
    redirectURL: auth,
  });
  const verify = (props = {}) => {
    let headers;
    proof.headers(
      {
        ...d,
        url: callback,
        requestHeaders: { "x-wenwen-redirect-state": "untrusted" },
        ...props,
      },
      (r) => (headers = r.requestHeaders),
    );
    return headers;
  };
  for (const source of [
    "https://www.zhihu.com/authorize",
    "https://openapi.zhihu.com/other",
  ]) {
    proof.redirect({ ...d, url: source, redirectURL: callback });
    assert.deepEqual(verify(), {});
  }
  proof.redirect({ ...d, url: auth, redirectURL: callback });
  assert.deepEqual(verify({ resourceType: "subFrame" }), {});
  assert.deepEqual(verify({ webContentsId: 8 }), {});
  assert.deepEqual(verify({ id: 23 }), {});
  assert.deepEqual(verify({ url: callback + "1" }), {});
  assert.deepEqual(verify(), { "X-Wenwen-Redirect-State": "example" });
  assert.deepEqual(verify(), {});
});
