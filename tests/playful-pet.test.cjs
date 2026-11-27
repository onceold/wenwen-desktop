const test = require("node:test");
const assert = require("node:assert/strict");
const { PlayfulPet } = require("../packages/core-services/playful-pet.cjs");
const { Conversation } = require("../packages/core-services/conversation.cjs");
const bounds = { x: 0, width: 230 },
  area = { x: 0, width: 500 };
test("guess commits a reachable direction, settles once and cools down", () => {
  for (const choice of [-1, 1]) {
    const p = new PlayfulPet();
    assert.ok(p.start("guess", bounds, area, 100));
    assert.equal(p.round.direction, 1);
    assert.equal(p.guess(77, choice, 200), false);
    assert.ok(p.guess(p.round.id, choice, 200));
    assert.equal(p.guess(p.round.id, choice, 201), false);
    assert.equal(p.step(425).x, 27);
    assert.equal(
      p.step(650).text,
      choice === 1 ? "被你猜到了。" : "嘿嘿，这边。",
    );
    assert.equal(p.start("guess", bounds, area, 700), false);
  }
});
test("unanswered game expires once and late guesses cannot revive it", () => {
  const p = new PlayfulPet();
  assert.ok(p.start("guess", bounds, area, 100));
  assert.equal(p.guess(p.round.id, -1, 8100), false);
  assert.deepEqual(p.step(8100), { timeout: true });
  assert.equal(p.step(8101), undefined);
});
test("pass turns back before resting, and repeated catches stay quiet", () => {
  const p = new PlayfulPet();
  assert.equal(p.start("pass", bounds, { x: 0, width: 250 }, 100), false);
  p.start("pass", bounds, area, 100);
  assert.equal(p.step(550).direction, -1);
  assert.equal(p.step(1100).mode, "rest");
  assert.equal(p.catchReaction(100), "我刚才跑到哪儿了？");
  assert.equal(p.catchReaction(101), "sway");
});
test("AI can choose silence, pass or guess without creating chat history", async () => {
  for (const action of ["nothing", "pass", "guess"]) {
    const chat = new Conversation({
      getConfig: () => ({
        baseUrl: "https://example.com",
        model: "test",
        apiKey: "",
      }),
      fetch: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ action, confidence: 1, text: "" }),
                },
              },
            ],
          }),
        ),
    });
    const seen = [];
    await chat.invite(
      { idleSeconds: 240 },
      () => true,
      (c) => {
        seen.push(c.action);
        return { allowed: true };
      },
    );
    assert.deepEqual(seen, action === "nothing" ? [] : [action]);
    assert.deepEqual(chat.messages, []);
  }
});
