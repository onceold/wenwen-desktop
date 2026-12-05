// Grounded actions use baked anatomical drawings. Only an action that is
// actually visible updates its canvas; repeated IPC snapshots keep its phase.
const expressiveActions = (() => {
  const pose = document.querySelector(".wenwen-pose");
  const canvas = document.createElement("canvas");
  const cell = 320;
  canvas.width = canvas.height = cell;
  canvas.className = "wenwen-expression";
  canvas.setAttribute("aria-hidden", "true");
  pose.append(canvas);
  const ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const atlases = new Map();
  for (const name of Object.keys(expressionFrames)) {
    const atlas = new Image();
    atlas.src = "expression-" + name + ".webp";
    atlas
      .decode()
      .then(() => atlases.set(name, atlas))
      .catch(() => {});
  }
  const curves = {
    // Milliseconds, normalized position in the strip. A deliberate first
    // blink finishes just after the handoff, followed by a smaller blink.
    blink: [
      [0, 0],
      [120, 0],
      [210, 1],
      [335, 1],
      [445, 0],
      [560, 0],
      [635, 0.9],
      [680, 0.9],
      [790, 0],
      [2900, 0],
    ],
    gaze: [
      [0, 0.5],
      [110, 0.5],
      [530, 0],
      [960, 0],
      [1330, 0.5],
      [1680, 1],
      [2200, 1],
      [2610, 0.5],
      [2870, 0.5],
    ],
    stretch: [
      [0, 0],
      [190, 0.12],
      [850, 1],
      [1500, 1],
      [1820, 0.85],
      [2300, 0],
      [2700, 0],
    ],
    hop: [
      [0, 0],
      [220, 0],
      [380, 0.92],
      [505, 1],
      [620, 1],
      [770, 0.35],
      [820, 0],
      [1570, 0],
    ],
  };
  function track(curve, time) {
    for (let i = 1; i < curve.length; i++) {
      const [end, b] = curve[i];
      if (time <= end) {
        const [start, a] = curve[i - 1];
        const u = (time - start) / (end - start);
        return a + (b - a) * u * u * (3 - 2 * u);
      }
    }
    return curve[curve.length - 1][1];
  }
  const stillFrames = { blink: 8, gaze: 0, sway: 44, stretch: 20, hop: 0 };
  let active,
    lastStill,
    start = 0,
    lastFrame = -1,
    face;
  function update(now = performance.now()) {
    const body = document.body;
    const name = body.dataset.mode;
    if (
      !atlases.has(name) ||
      body.dataset.air !== "ground" ||
      body.matches(".paused,.dragging") ||
      document.hidden
    ) {
      if (active) {
        active = null;
        face = null;
        lastFrame = -1;
        body.classList.remove("playing-expression");
        canvas.style.transform = "";
      }
      return;
    }
    const still = reduced.matches || body.classList.contains("reduced-motion");
    if (name !== active || lastStill !== still) {
      active = name;
      lastStill = still;
      start = now;
      lastFrame = -1;
      canvas.style.transform = "";
      body.classList.add("playing-expression");
    }
    const once = body.dataset.automatic === "true";
    const elapsed = Math.max(0, now - start);
    const landmarks = expressionFrames[name];
    let index;
    if (still) {
      index = stillFrames[name];
    } else if (name === "sway") {
      index = Math.floor(
        ((((once ? Math.min(elapsed, 1850) : elapsed) + 325) % 1850) / 1850) *
          landmarks.length,
      );
    } else {
      const curve = curves[name];
      const duration = curve[curve.length - 1][0];
      const t = once ? Math.min(elapsed, duration) : elapsed % duration;
      index = Math.round(track(curve, t) * (landmarks.length - 1));
      if (name === "hop") {
        // Compression, toe-off, ballistic flight, contact and settling.
        const flight = Math.min(1, Math.max(0, (t - 230) / 570));
        const lift = 35 * 4 * flight * (1 - flight);
        const squash = track(
          [
            [0, 0],
            [155, 0.13],
            [230, -0.07],
            [360, 0],
            [720, 0],
            [805, -0.04],
            [868, 0.12],
            [985, -0.025],
            [1080, 0],
          ],
          t,
        );
        canvas.style.transform = `translateY(${-lift}px) scale(${1 + squash * 0.62},${1 - squash})`;
      }
    }
    if (lastFrame !== index) {
      ctx.clearRect(0, 0, cell, cell);
      ctx.drawImage(
        atlases.get(name),
        (index % 5) * cell,
        Math.floor(index / 5) * cell,
        cell,
        cell,
        0,
        0,
        cell,
        cell,
      );
      face = landmarks[index];
      lastFrame = index;
    }
  }
  function replay(name) {
    if (name === active) {
      start = performance.now();
      update(start);
    }
  }
  reduced.addEventListener("change", () => update());
  return {
    update,
    replay,
    canvas,
    get face() {
      return face;
    },
  };
})();
