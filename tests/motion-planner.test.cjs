const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MotionPlanner,
} = require("../packages/core-services/motion-planner.cjs");
const {
  PresenceCycle,
} = require("../packages/core-services/presence-cycle.cjs");
const make = (fetch) =>
  new MotionPlanner(new PresenceCycle(), {
    getConfig: () => ({
      baseUrl: "https://example.invalid",
      model: "wenwen",
      apiKey: "",
      installId: "test",
    }),
    fetch,
  });
const response = () =>
  Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({ steps: [{ mode: "gaze", seconds: 90 }] }),
        },
      },
    ],
  });
test("only hour and mode sent under shared invite quota, one plan per two hours", async () => {
  const requests = [];
  const p = make(async (_, opts) => {
    requests.push(JSON.parse(opts.body));
    return response();
  });
  await p.refresh(0, 12, () => false);
  assert.equal(requests.length, 0);
  await p.refresh(0, 12, () => true);
  await p.refresh(7199999, 13, () => true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "wenwen-invite");
  assert.deepEqual(JSON.parse(requests[0].messages[1].content), {
    hour: 12,
    mode: "idle",
  });
  assert.equal(p.cycle.steps[0].mode, "gaze");
  await p.refresh(7200000, 14, () => true);
  assert.equal(requests.length, 2);
});
test("a cancelled or no longer eligible plan cannot take over, even if transport ignores abort", async () => {
  for (const cancel of [true, false]) {
    let finish,
      allowed = true,
      calls = 0;
    const p = make(() => {
      calls++;
      return new Promise((r) => (finish = r));
    });
    const request = p.refresh(0, 9, () => allowed);
    await p.refresh(1000, 9, () => true);
    if (cancel) p.forget();
    else allowed = false;
    finish(response());
    await request;
    assert.equal(calls, 1);
    assert.deepEqual(p.cycle.steps, []);
    if (cancel) assert.equal(p.retryAt, 0);
  }
});
test("429 and invalid plans back off and preserve the last validated plan", async () => {
  for (const reply of [
    new Response("", { status: 429 }),
    Response.json({
      choices: [
        { message: { content: '{"steps":[{"mode":"run","seconds":4}]}' } },
      ],
    }),
  ]) {
    let calls = 0;
    const p = make(async () => (++calls === 1 ? response() : reply));
    await p.refresh(0, 9, () => true);
    await p.refresh(7200000, 11, () => true);
    await p.refresh(7201000, 11, () => true);
    assert.equal(calls, 2);
    assert.equal(p.retryAt, 9000000);
    assert.equal(p.cycle.steps[0].mode, "gaze");
  }
});
