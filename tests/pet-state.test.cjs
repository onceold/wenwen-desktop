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
