const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Store, checkAction } = require("../packages/core-services/index.cjs");
const today = new Date(2026, 11, 31, 23, 58);
const tomorrow = new Date(2027, 0, 1, 12);
function setup(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, "../.cache/wenwen-consent-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new Store(dir);
}
test("consent reaches only the next local day, survives restart and shares one budget write", (t) => {
  let store = setup(t);
  assert.throws(() => store.scheduleFollowup(today));
  store.updateSettings({ proactiveEnabled: true });
  store.scheduleFollowup(today);
  store.scheduleFollowup(today);
  assert.equal(store.state.followupDay, "2027-01-01");
  store = new Store(store.dir);
  assert.equal(store.recordInterruption(today, true), false);
  assert.equal(store.recordInterruption(tomorrow, true), true);
  assert.equal(store.recordInterruption(tomorrow, true), false);
  assert.equal(store.state.usage.count, 1);
  assert.equal(new Store(store.dir).state.followupDay, "");
  assert.equal(
    checkAction(
      store.state,
      { action: "ask_to_listen", confidence: 1 },
      tomorrow,
    ).allowed,
    false,
  );
});
test("cancel, disabled invitations, silence on due day and expiry remove consent", (t) => {
  const store = setup(t);
  for (const stop of [
    () => store.cancelFollowup(),
    () => {
      store.updateSettings({ proactiveEnabled: false });
      store.updateSettings({ proactiveEnabled: true });
    },
    () => {
      store.updateSettings({ silentDay: "2027-01-01" });
      store.updateSettings({ silentDay: "" });
    },
    () => store.expireFollowup(new Date(2027, 0, 2, 8)),
  ]) {
    store.updateSettings({ proactiveEnabled: true });
    store.scheduleFollowup(today);
    stop();
    assert.equal(
      new Store(store.dir).recordInterruption(tomorrow, true),
      false,
    );
    assert.equal(store.state.usage.count, 0);
  }
});
test("a failed save leaves the due consent and budget available for retry", (t) => {
  const store = setup(t);
  store.updateSettings({ proactiveEnabled: true });
  store.scheduleFollowup(today);
  const save = store.save;
  store.save = () => {
    throw Error("disk full");
  };
  assert.throws(() => store.recordInterruption(tomorrow, true), /disk full/);
  assert.equal(store.state.followupDay, "2027-01-01");
  assert.equal(store.state.usage.count, 0);
  store.save = save;
  assert.equal(store.recordInterruption(tomorrow, true), true);
});
