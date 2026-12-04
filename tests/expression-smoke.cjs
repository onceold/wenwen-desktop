const assert = require("node:assert/strict");

// Exercise the real menu and snapshot notifications. Sample the visible eye
// pixels so a timer advancing behind an open-eyed sprite cannot pass.
module.exports = async function checkExpressions(main, pet) {
  const run = (fn, arg) =>
    pet.webContents.executeJavaScript(
      "(" + fn.toString() + ")(" + JSON.stringify(arg) + ")",
    );
  await main.webContents.executeJavaScript(
    "window.treehole.command('preview')",
  );
  const result = await run(async () => {
    const byId = (id) => document.getElementById(id);
    const next = () => new Promise(requestAnimationFrame);
    const waitFor = async (condition) => {
      const until = performance.now() + 2500;
      while (!condition()) {
        if (performance.now() > until) throw Error("等待桌宠界面超时");
        await next();
      }
    };
    const tools = byId("tools-toggle"),
      actions = byId("actions-toggle");
    const picture = document.querySelector(".wenwen-expression");
    const ctx = picture.getContext("2d");
    const still =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      byId("motion").checked;
    await waitFor(() => !byId("bubble").hidden);
    async function pick(name) {
      if (byId("pet-tools").hidden) tools.click();
      if (byId("actions-panel").hidden) actions.click();
      document.querySelector('[data-pet-action="' + name + '"]').click();
      await waitFor(
        () =>
          byId("actions-panel").hidden &&
          byId("pet-tools").hidden &&
          document.body.dataset.mode === name &&
          document.body.classList.contains("playing-expression"),
      );
      if (
        tools.getAttribute("aria-expanded") !== "false" ||
        actions.getAttribute("aria-expanded") !== "false" ||
        !byId("bubble").hidden ||
        getComputedStyle(picture).display === "none"
      ) {
        throw Error("选完动作后没有收起弹框，或姿势不可见：" + name);
      }
    }
    async function sample(name, duration) {
      await pick(name);
      let low = Infinity,
        high = 0,
        earlyClosed = Infinity,
        top = 0;
      const frames = new Set();
      const start = performance.now();
      do {
        if (document.querySelector(".motion-surface").hidden) {
          frames.add(expressionFrames[name].indexOf(expressiveActions.face));
          if (name === "blink") {
            const bytes = ctx.getImageData(75, 125, 27, 42).data;
            let ink = 0;
            for (let i = 0; i < bytes.length; i += 4)
              if (bytes[i] < 140 && bytes[i + 3] > 200) ink++;
            low = Math.min(low, ink);
            high = Math.max(high, ink);
            if (ink < 110)
              earlyClosed = Math.min(earlyClosed, performance.now() - start);
          }
          const transform = getComputedStyle(picture).transform;
          if (transform !== "none")
            top = Math.min(top, new DOMMatrix(transform).f);
        }
        await next();
      } while (performance.now() - start < duration);
      return { frames: [...frames], low, high, earlyClosed, top };
    }
    const readings = {};
    for (const [name, ms] of Object.entries({
      blink: 1080,
      gaze: 2700,
      sway: 2040,
      stretch: 2450,
      hop: 1250,
    })) {
      readings[name] = await sample(name, still ? 650 : ms);
      if (name === "blink")
        readings.repeat = await sample("blink", still ? 300 : 820);
    }
    if (!still) byId("motion").click();
    readings.reduced = await sample("blink", 520);
    if (!still) byId("motion").click();
    await window.treehole.command("pet-mode", "auto");
    return { still, readings };
  });
  const { still, readings } = result;
  if (!still) {
    for (const eye of [readings.blink, readings.repeat]) {
      assert.ok(
        eye.low < eye.high * 0.55 && eye.earlyClosed < 500,
        JSON.stringify(eye),
      );
    }
    assert.ok(
      readings.gaze.frames.includes(0) && readings.gaze.frames.includes(24),
    );
    assert.ok(readings.sway.frames.length >= 12);
    assert.ok(
      readings.stretch.frames.includes(20) &&
        readings.stretch.frames.includes(0),
    );
    assert.ok(readings.hop.top < -25 && readings.hop.frames.includes(14));
  }
  assert.deepEqual(readings.reduced.frames, [8]);
  console.log("Expressions and action popovers passed", JSON.stringify(result));
};
