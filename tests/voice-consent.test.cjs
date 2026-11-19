const { test } = require("node:test");
const assert = require("node:assert/strict");
const { VoiceConsent } = require("../packages/modules/voice/consent.cjs");

test("permission is explicit; each visible session consumes a fresh consent", async () => {
  let requests = 0;
  const gate = new VoiceConsent(async () => ++requests > 1);
  assert.equal(requests, 0);
  assert.equal(await gate.enable(false), false);
  assert.equal(requests, 0);
  assert.equal(await gate.enable(true), false);
  assert.equal(gate.begin(true), null);
  assert.equal(await gate.enable(true), true);
  assert.equal(gate.begin(false), null);
  assert.equal(gate.confirm(null, true), false);
  const cancelled = gate.begin(true);
  gate.cancel();
  const fresh = gate.begin(true);
  assert.equal(gate.confirm(cancelled, true), false);
  assert.equal(gate.confirm(fresh, true), true);
  assert.equal(gate.confirm(fresh, true), false);
  const hidden = gate.begin(true);
  assert.equal(gate.confirm(hidden, false), false);
  assert.equal(gate.confirm(hidden, true), false);
});

test("disable invalidates late permission; permission errors fail closed", async () => {
  let resolve;
  const gate = new VoiceConsent(() => new Promise((done) => (resolve = done)));
  const pending = gate.enable(true);
  gate.disable();
  resolve(true);
  assert.equal(await pending, false);
  assert.equal(gate.state, "off");
  const broken = new VoiceConsent(async () => {
    throw Error();
  });
  assert.equal(await broken.enable(true), false);
  assert.equal(broken.begin(true), null);
});
