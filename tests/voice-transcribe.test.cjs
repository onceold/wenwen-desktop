const { test } = require("node:test");
const assert = require("node:assert/strict");
const { transcribe } = require("../packages/modules/voice/transcribe.cjs");
test("silence is not hallucinated and cancellation wins", async () => {
  assert.equal(await transcribe(new Int16Array(1600)), "");
  await assert.rejects(
    transcribe(new Int16Array(1600), AbortSignal.abort()),
    /取消/,
  );
});
test("reject invalid PCM before launching the recognizer", () => {
  for (const samples of [
    null,
    new Uint8Array(8),
    new Int16Array(),
    new Int16Array(960001),
  ])
    assert.throws(() => transcribe(samples), /无效/);
});
