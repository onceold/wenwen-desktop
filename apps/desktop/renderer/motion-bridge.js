// Between actions the original renderer owns every pixel. During a handoff
// sample its live sprite, including the gait frame, CSS transforms and facing.
const wenwenMotion = (() => {
  const stage = document.querySelector(".pet-stage");
  const pet = stage.querySelector(".wenwen");
  const pose = pet.querySelector(".wenwen-pose");
  const awake = pose.querySelector(".wenwen-awake");
  const rest = pose.querySelector(".wenwen-rest");
  const animal = pose.querySelector(".wenwen-animal");
  const held = pose.querySelector(".wenwen-held");
  const interaction = pose.querySelector(".wenwen-interaction");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const width = stage.offsetWidth,
    height = stage.offsetHeight;
  const size = pet.offsetWidth;
  const density = Math.min(2, window.devicePixelRatio || 1);
  function surface() {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    return canvas;
  }
  const visible = surface(),
    from = surface(),
    to = surface();
  visible.className = "motion-surface";
  visible.setAttribute("aria-hidden", "true");
  visible.hidden = true;
  pet.after(visible);
  let loaded = false,
    previous = null,
    handoff = null,
    displayedFace;
  const atlas = {};
  async function prepare(name, cols, rows, filtered) {
    const image = new Image();
    image.src = "wenwen-" + name + ".png";
    await image.decode();
    // Cache small cells once so a quick succession of actions never resizes
    // the original megapixel sprite sheets on each frame.
    atlas[name] = Array.from({ length: cols * rows }, (_, i) => {
      const cell = document.createElement("canvas");
      cell.width = cell.height = Math.round(size * density);
      const ctx = cell.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      if (filtered) ctx.filter = "url(#sprite-alpha)";
      const w = image.width / cols,
        h = image.height / rows;
      ctx.drawImage(
        image,
        (i % cols) * w,
        Math.floor(i / cols) * h,
        w,
        h,
        0,
        0,
        cell.width,
        cell.height,
      );
      return cell;
    });
  }
  Promise.all([
    awake.decode(),
    rest.decode(),
    prepare("animal", 4, 3, true),
    prepare("held", 2, 1, true),
    prepare("interaction", 3, 2, false),
  ])
    .then(() => {
      loaded = true;
      document.body.classList.add("motion-enabled");
    })
    .catch(() => {
      /* The original CSS renderer remains available. */
    });

  // Eye line (x, y) and approximate face width, measured in a 200-unit cell.
  // Registration keeps the face together as the centre of mass changes.
  const sitting = [72, 93, 116, 74, 157, 166, 107];
  const faces = {
    animal: [
      [42, 96, 89, 110, 134, 169, 100],
      [39, 92, 90, 119, 126, 170, 91],
      [39, 86, 91, 121, 120, 172, 90],
      [39, 96, 89, 111, 134, 170, 94],
      [38, 131, 83, 116, 119, 171, 106],
      [36, 131, 83, 119, 117, 169, 106],
      [36, 131, 83, 122, 117, 168, 102],
      [36, 131, 83, 116, 117, 172, 105],
      [57, 78, 92, 102, 144, 166, 118],
      [57, 77, 92, 112, 144, 171, 124],
      [57, 76, 92, 110, 144, 169, 122],
      [57, 78, 92, 103, 144, 170, 122],
    ],
    held: [
      [105, 148, 79, 100, 97, 94, 37],
      [96, 71, 77, 91, 137, 99, 175],
    ],
    interaction: [
      [70, 103, 94, 130, 136, 166, 62],
      [57, 95, 91, 131, 133, 170, 74],
      [52, 88, 94, 119, 139, 157, 78],
      [53, 103, 93, 123, 137, 165, 98],
      [50, 105, 93, 120, 137, 162, 92],
      [54, 101, 93, 119, 137, 161, 92],
    ],
  };
  function matrixFor(style) {
    const [x, y] = style.transformOrigin.split(" ").map(parseFloat);
    const matrix = new DOMMatrix();
    const [tx = 0, ty = 0] =
      style.translate === "none"
        ? []
        : style.translate.split(" ").map(parseFloat);
    matrix.translateSelf(tx, ty).translateSelf(x, y);
    if (style.scale !== "none") {
      const [sx, sy = sx] = style.scale.split(" ").map(Number);
      matrix.scaleSelf(sx, sy);
    }
    if (style.transform !== "none")
      matrix.multiplySelf(new DOMMatrix(style.transform));
    return matrix.translateSelf(-x, -y);
  }
  function frameIndex(style, cols, rows) {
    return (
      Math.round((parseFloat(style.backgroundPositionX) * (cols - 1)) / 100) +
      cols *
        Math.round((parseFloat(style.backgroundPositionY) * (rows - 1)) / 100)
    );
  }
  function capture(canvas) {
    const ctx = canvas.getContext("2d");
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const root = new DOMMatrix()
      .translate(pet.offsetLeft, pet.offsetTop)
      .multiply(matrixFor(getComputedStyle(pet)))
      .multiply(matrixFor(getComputedStyle(pose)));
    let fx = 0,
      fy = 0,
      faceWidth = 0,
      total = 0;
    const hip = { x: 0, y: 0 },
      tip = { x: 0, y: 0 };
    function draw(image, face, alpha, matrix = root) {
      if (!(alpha > 0)) return;
      ctx.setTransform(
        canvas.width / width,
        0,
        0,
        canvas.height / height,
        0,
        0,
      );
      ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
      ctx.globalAlpha = alpha;
      ctx.drawImage(image, 0, 0, size, size);
      const point = matrix.transformPoint({
        x: (face[0] * size) / 200,
        y: (face[1] * size) / 200,
      });
      fx += point.x * alpha;
      fy += point.y * alpha;
      faceWidth += face[2] * Math.hypot(matrix.a, matrix.b) * alpha;
      for (const [anchor, index] of [
        [hip, 3],
        [tip, 5],
      ]) {
        const joint = matrix.transformPoint({
          x: (face[index] * size) / 200,
          y: (face[index + 1] * size) / 200,
        });
        anchor.x += joint.x * alpha;
        anchor.y += joint.y * alpha;
      }
      total += alpha;
    }
    draw(awake, sitting, Number(getComputedStyle(awake).opacity));
    draw(rest, sitting, Number(getComputedStyle(rest).opacity));
    if (expressiveActions.face) {
      draw(
        expressiveActions.canvas,
        expressiveActions.face,
        1,
        root.multiply(matrixFor(getComputedStyle(expressiveActions.canvas))),
      );
    }
    function drawSheet(element, name, cols, rows) {
      const style = getComputedStyle(element);
      if (style.display === "none") return;
      const i = frameIndex(style, cols, rows);
      draw(
        atlas[name][i],
        faces[name][i],
        Number(style.opacity),
        root.multiply(matrixFor(style)),
      );
    }
    drawSheet(animal, "animal", 4, 3);
    drawSheet(held, "held", 2, 1);
    const opacity = Number(getComputedStyle(interaction).opacity);
    if (opacity)
      Array.from(interaction.children).forEach((frame, i) =>
        draw(
          atlas.interaction[i],
          faces.interaction[i],
          opacity * Number(frame.style.opacity),
        ),
      );
    ctx.globalAlpha = 1;
    ctx.resetTransform();
    return total
      ? {
          x: fx / total,
          y: fy / total,
          width: faceWidth / total,
          hip: { x: hip.x / total, y: hip.y / total },
          tip: { x: tip.x / total, y: tip.y / total },
        }
      : null;
  }

  // Each entry describes the incoming weight shift (dip, lean, compression)
  // and how long it takes to settle. Outgoing movement contributes as well.
  const profiles = {
    idle: [280, 1, 0, 0.012],
    blink: [210, 1, -1, 0.01],
    gaze: [330, -1, -3, 0.01],
    sway: [340, 1, 4, 0.015],
    stretch: [390, -3, -1, -0.035],
    hop: [300, 5, 1, 0.065],
    run: [310, 3, -5, 0.045],
    crawl: [420, 4, -3, 0.055],
    scratch: [360, 1, 4, 0.025],
    rest: [510, 3, 3, 0.035],
    "hug-icon": [400, 2, -4, 0.03],
    "nibble-icon": [290, 1, -3, 0.025],
    bubble: [250, -2, -2, 0.01],
    body: [160, -3, 1, -0.035],
    ear: [210, -3, -5, -0.045],
    tail: [260, -4, 22, -0.04],
    falling: [170, -1, -2, -0.05],
    landing: [135, 3, 0, 0.06],
    braking: [175, 3, 4, 0.04],
    stopped: [200, 1, -1, 0.02],
  };
  function describe(mode = "idle", air, travel, icon) {
    const phase = air?.phase || "ground";
    if (phase !== "ground") {
      const name = phase === "held" ? air.grip || "body" : phase;
      return { key: "air/" + name, name, direction: 1 };
    }
    const gait = ["run", "crawl", "scratch"].includes(mode);
    const direction = gait && travel?.direction === 1 ? -1 : 1;
    const movement = mode === "run" ? travel?.phase || "idle" : "";
    const name = ["braking", "stopped"].includes(movement) ? movement : mode;
    const start = ["hug-icon", "nibble-icon"].includes(mode)
      ? icon?.started || 0
      : 0;
    return {
      key: [mode, direction, movement, start].join("/"),
      name,
      direction,
    };
  }
  function stop() {
    handoff = null;
    visible.hidden = true;
    stage.classList.remove("motion-blending");
  }
  function snapshotCanvas(dest, src) {
    const ctx = dest.getContext("2d");
    ctx.save();
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }
  function before(mode, air, travel, icon, active) {
    const next = describe(mode, air, travel, icon);
    const last = previous;
    previous = next;
    if (
      !active ||
      !loaded ||
      !last ||
      reduce.matches ||
      document.hidden ||
      document.body.matches(".reduced-motion,.paused")
    ) {
      stop();
      return;
    }
    if (last.key === next.key) return;
    let origin;
    if (handoff) {
      snapshotCanvas(from, visible);
      origin = displayedFace;
    } else {
      origin = capture(from);
    }
    if (!origin) {
      stop();
      return;
    }
    const into = profiles[next.name] || profiles.idle;
    const out = profiles[last.name] || profiles.idle;
    const airMove = next.key.startsWith("air/");
    const duration = airMove
      ? into[0]
      : Math.round(into[0] * 0.7 + out[0] * 0.3);
    handoff = {
      origin,
      last,
      next,
      out,
      into,
      duration,
      start: performance.now(),
      screenY: window.screenY,
    };
    displayedFace = origin;
    snapshotCanvas(visible, from);
    visible.hidden = false;
    stage.classList.add("motion-blending");
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const warped = surface();
  function paint() {
    if (!handoff) return;
    if (
      reduce.matches ||
      document.hidden ||
      document.body.matches(".reduced-motion,.paused")
    ) {
      stop();
      return;
    }
    const { origin, last, next, into, out, duration, start, screenY } = handoff;
    const t = Math.min(1, (performance.now() - start) / duration);
    if (t >= 1) {
      stop();
      return;
    }
    const target = capture(to);
    if (!target) return;
    const u = ease(t),
      arc = Math.sin(Math.PI * u);
    const turn = last.direction !== next.direction;
    const reverseStride = turn && last.name === next.name;
    const turningWidth = turn ? 1 - 0.26 * arc : 1;
    const tuck =
      last.name === "tail" || next.name === "tail" ? 1 - 0.18 * arc * arc : 1;
    // The native window uses two floor heights, 12 DIP apart, for running
    // and sitting. Ease this height difference while leaving drag physics live.
    const changeFloor =
      ["run", "crawl"].includes(last.name) !==
      ["run", "crawl"].includes(next.name);
    const delta = screenY - window.screenY;
    const groundOffset =
      changeFloor && Math.abs(delta) <= 14 && !next.key.startsWith("air/")
        ? delta
        : 0;
    const face = {
      x: lerp(origin.x, target.x, u),
      y:
        lerp(origin.y + groundOffset, target.y, u) +
        arc * (into[1] - out[1] * 0.4),
      width: lerp(origin.width, target.width, u),
    };
    motionWarp.skeleton(face, origin, target, u);
    const lean =
      arc * (into[2] * next.direction - out[2] * last.direction * 0.65);
    const squash = arc * (into[3] + out[3] * 0.35);
    const exchange =
      reverseStride || last.name === "tail" || next.name === "tail"
        ? 0.15
        : 0.26;
    const mix = ease(Math.max(0, Math.min(1, (t - 0.5) / exchange + 0.5)));
    const ctx = visible.getContext("2d");
    ctx.resetTransform();
    ctx.clearRect(0, 0, visible.width, visible.height);
    function layer(bitmap, anchor, weight) {
      if (weight <= 0) return;
      const wc = warped.getContext("2d");
      wc.resetTransform();
      wc.clearRect(0, 0, warped.width, warped.height);
      wc.setTransform(warped.width / width, 0, 0, warped.height / height, 0, 0);
      wc.translate(face.x, face.y);
      wc.rotate((lean * Math.PI) / 180);
      wc.scale((1 + squash) * turningWidth * tuck, (1 - squash) * tuck);
      wc.translate(-face.x, -face.y);
      if (reverseStride) {
        const scale = face.width / anchor.width;
        wc.translate(face.x, face.y);
        wc.scale(scale, scale);
        wc.translate(-anchor.x, -anchor.y);
        wc.drawImage(bitmap, 0, 0, width, height);
      } else {
        motionWarp.imageAt(wc, bitmap, anchor, face, width, height);
      }
      ctx.globalAlpha = weight;
      ctx.drawImage(warped, 0, 0);
    }
    // Add premultiplied colour and alpha. Source-over at 50/50 makes an
    // otherwise opaque face translucent in the middle of a transition.
    ctx.globalCompositeOperation = "lighter";
    // On a reversal the pet glances forward before facing the other way.
    // A real front pose keeps the head readable at the centre of the turn.
    const glance = reverseStride
      ? ease(Math.max(0, Math.min(1, (0.31 - Math.abs(t - 0.5)) / 0.18)))
      : 0;
    layer(from, origin, (1 - mix) * (1 - glance));
    layer(to, target, mix * (1 - glance));
    if (glance > 0) {
      ctx.save();
      ctx.setTransform(
        visible.width / width,
        0,
        0,
        visible.height / height,
        0,
        0,
      );
      ctx.translate(face.x, face.y);
      ctx.rotate((lean * Math.PI) / 180);
      const scale = face.width / sitting[2];
      ctx.scale(scale, scale * 0.94);
      ctx.translate((-sitting[0] * size) / 200, (-sitting[1] * size) / 200);
      ctx.globalAlpha = glance;
      ctx.drawImage(awake, 0, 0, size, size);
      ctx.restore();
    }
    const posed = new DOMMatrix()
      .translate(face.x, face.y)
      .rotate(lean)
      .scale((1 + squash) * turningWidth * tuck, (1 - squash) * tuck)
      .translate(-face.x, -face.y);
    displayedFace = {
      ...face,
      hip: posed.transformPoint(face.hip),
      tip: posed.transformPoint(face.tip),
    };
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.resetTransform();
  }
  reduce.addEventListener("change", stop);
  document.addEventListener("visibilitychange", stop);
  document.querySelector("#motion").addEventListener("change", stop);
  return { before, paint };
})();
