const test = require("node:test");
const assert = require("node:assert/strict");
const {
  PetState,
  visiblePosition,
} = require("../packages/core-services/pet-state.cjs");
test("pet state: bubble priority, expiry, pause and event snapshots", () => {
  let now = 0;
  const events = [];
  const pet = new PetState(
    (s) => events.push(s),
    () => now,
  );
  pet.set("gaze");
  pet.say("你好", 1000);
  pet.set("stretch");
  assert.equal(pet.get().mode, "bubble");
  now += 500;
  assert.equal(pet.extend(), true);
  assert.equal(pet.get().text, "你好");
  now = 2501;
  assert.equal(pet.get().mode, "stretch");
  pet.setActive(false);
  assert.equal(pet.get().mode, "idle");
  pet.setActive(true);
  assert.equal(pet.get().text, "");
  assert.throws(() => pet.set("recording"));
  assert.throws(() => pet.say("a".repeat(121)));
  assert.ok(events.length >= 4);
});
test("only the displayed invitation can be held, consumed or withdrawn", () => {
  let now = 0;
  const pet = new PetState(
    () => {},
    () => now,
  );
  pet.say("聊聊？", 8000, "chat");
  const first = pet.invitation.id;
  pet.holdInvitation(first, "pet", true);
  pet.holdInvitation(first, "main", true);
  now += 15000;
  pet.holdInvitation(first, "pet", false);
  now += 15000;
  assert.equal(pet.get().text, "聊聊？");
  pet.holdInvitation(first, "main", false);
  now += 8000;
  assert.equal(pet.takeInvitation(first), null);
  pet.say("回来啦？", 8000, "followup");
  const second = pet.invitation.id;
  assert.equal(pet.takeInvitation(first), null);
  assert.equal(pet.takeInvitation(second), "回来啦？");
  assert.equal(pet.takeInvitation(second), null);
  pet.say("还聊吗？", 8000, "chat");
  pet.say("你好");
  assert.equal(pet.invitation, null);
  assert.equal(pet.get().text, "你好");
});
test("pet position: negative display coordinates, unplug and invalid data", () => {
  const displays = [
    { x: -1920, y: 0, width: 1920, height: 1080 },
    { x: 0, y: 0, width: 1280, height: 720 },
  ];
  assert.deepEqual(visiblePosition({ x: -400, y: 900 }, displays), {
    x: -400,
    y: 810,
  });
  assert.deepEqual(visiblePosition({ x: -1800, y: 100 }, [displays[1]]), {
    x: 0,
    y: 100,
  });
  assert.deepEqual(visiblePosition({ x: NaN, y: 0 }, [displays[1]]), {
    x: 1030,
    y: 430,
  });
});
