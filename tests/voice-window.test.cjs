const { test } = require("node:test");
const assert = require("node:assert/strict");
const { CaptureLease } = require("../packages/modules/voice/capture-lease.cjs");

test("only a confirmed, visible window may request one audio stream", async () => {
  let visible = true,
    timer,
    ended = 0;
  const lease = new CaptureLease({
    visible: () => visible,
    permission: async () => true,
    expire: () => ended++,
    schedule: (callback, delay) => {
      assert.equal(delay, 60000);
      timer = callback;
      return 1;
    },
    clear: () => {},
  });
  assert.equal(lease.request(["audio"]), false);
  const ticket = await lease.prepare();
  assert.equal(lease.request(["audio"]), false);
  assert.equal(lease.confirm("wrong"), false);
  assert.equal(lease.confirm(ticket), true);
  assert.equal(lease.confirm(ticket), false);
  for (const types of [undefined, [], ["video"], ["audio", "video"]])
    assert.equal(lease.request(types), false);
  assert.equal(lease.request(["audio"]), true);
  assert.equal(lease.request(["audio"]), false);
  visible = false;
  assert.equal(lease.check("audio"), false);
  timer();
  assert.equal(ended, 1);
  assert.equal(lease.check("audio"), false);
});

test("closing during permission lookup invalidates pending confirmation", async () => {
  let finish;
  const lease = new CaptureLease({
    visible: () => true,
    permission: () => new Promise((resolve) => (finish = resolve)),
    expire: () => assert.fail(),
  });
  const pending = lease.prepare();
  lease.close();
  finish(true);
  assert.equal(await pending, null);
  assert.equal(lease.confirm(null), false);
});
