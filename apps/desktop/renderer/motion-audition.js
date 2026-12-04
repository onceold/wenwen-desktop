// Offline rehearsal for the companion renderer. All input here is local.
(() => {
  const state = {
    petState: { mode: "idle", active: true, text: "" },
    petMotion: "idle",
    petAir: { phase: "ground", grip: "body" },
    petTravel: { direction: -1, phase: "idle" },
    modules: [{ id: "autonomy", status: "running" }],
    iconInteraction: null,
  };
  const groups = [
    [
      "日常",
      {
        idle: "安静待机",
        blink: "眨眼",
        gaze: "张望",
        sway: "摇摆",
        stretch: "伸展",
        hop: "小跳",
        rest: "休息",
        bubble: "说话",
      },
    ],
    [
      "地面",
      {
        run: "向左跑",
        right: "向右跑",
        braking: "刹车",
        stopped: "停稳",
        crawl: "爬行",
        scratch: "挠头",
      },
    ],
    [
      "接触",
      {
        "hug-icon": "抱住图标",
        "nibble-icon": "啃咬图标",
        body: "抱起身体",
        ear: "拎起耳朵",
        tail: "抓尾倒吊",
        falling: "松手下落",
        landing: "着地缓冲",
      },
    ],
  ];
  const labels = Object.assign({}, ...groups.map(([, actions]) => actions));
  const panel = document.querySelector("#audition-actions");
  const caption = document.querySelector("#audition-status");
  const play = document.querySelector("#audition-play");
  const replay = document.querySelector("#audition-replay");
  const reduced = document.querySelector("#audition-reduce");
  const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
  let listener,
    current = "idle",
    pair,
    timer,
    sequence;
  function choose(name, remember = true) {
    const last = current;
    if (remember && name !== current) pair = [current, name];
    current = name;
    let mode = name,
      phase = "ground",
      grip = "body",
      travel = "idle";
    let direction = state.petTravel.direction;
    if (["body", "ear", "tail"].includes(name)) {
      mode = "idle";
      phase = "held";
      grip = name;
    }
    if (["falling", "landing"].includes(name)) {
      mode = "idle";
      phase = name;
    }
    if (["run", "right", "braking", "stopped"].includes(name)) {
      mode = "run";
      if (name === "run" || name === "right")
        direction = name === "right" ? 1 : -1;
      travel = ["run", "right"].includes(name) ? "running" : name;
    }
    state.petState = {
      mode,
      active: true,
      text: name === "bubble" ? "我在这里。" : "",
    };
    state.petMotion = mode;
    state.iconInteraction = name.endsWith("-icon")
      ? { started: Date.now() }
      : null;
    state.petAir = { phase, grip };
    state.petTravel = { phase: travel, direction };
    listener?.(state);
    if (last === name) expressiveActions.replay(name);
    for (const b of panel.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.value === name));
    caption.textContent =
      last === name ? labels[name] : labels[last] + " → " + labels[name];
    replay.disabled = !pair;
  }
  function stop() {
    clearTimeout(timer);
    sequence = null;
    play.textContent = "连续试播";
    play.setAttribute("aria-pressed", "false");
  }
  for (const [title, actions] of groups) {
    const row = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = title;
    row.append(legend);
    for (const [id, label] of Object.entries(actions)) {
      const b = document.createElement("button");
      b.type = "button";
      b.value = id;
      b.textContent = label;
      b.setAttribute("aria-pressed", String(id === current));
      b.onclick = () => {
        stop();
        choose(id);
      };
      row.append(b);
    }
    panel.append(row);
  }
  const playlist = [
    "idle",
    "gaze",
    "blink",
    "sway",
    "stretch",
    "hop",
    "run",
    "braking",
    "stopped",
    "right",
    "crawl",
    "scratch",
    "hug-icon",
    "nibble-icon",
    "body",
    "ear",
    "tail",
    "falling",
    "landing",
    "bubble",
    "rest",
    "idle",
  ];
  play.onclick = () => {
    if (sequence) {
      stop();
      return;
    }
    clearTimeout(timer);
    sequence = [...playlist];
    play.textContent = "暂停试播";
    play.setAttribute("aria-pressed", "true");
    function next() {
      if (!sequence?.length) {
        stop();
        return;
      }
      const name = sequence.shift();
      choose(name);
      const dwell = {
        falling: 420,
        landing: 500,
        gaze: 3000,
        sway: 2050,
        stretch: 2800,
        hop: 1650,
      };
      timer = setTimeout(
        next,
        dwell[name] ?? (name.endsWith("-icon") ? 2500 : 1400),
      );
    }
    next();
  };
  replay.onclick = () => {
    if (!pair) return;
    stop();
    const [a, b] = pair;
    choose(a, false);
    timer = setTimeout(() => choose(b, false), 750);
  };
  reduced.onchange = () => document.querySelector("#motion").click();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  window.treehole = {
    subscribe(fn) {
      listener = fn;
    },
    async command(command, value) {
      if (command === "pet-mode") {
        stop();
        choose(value === "auto" ? "idle" : value);
      }
      if (command === "pet-drag") {
        stop();
        choose(value || "falling");
        if (!value)
          timer = setTimeout(() => {
            choose("landing");
            timer = setTimeout(() => choose("idle"), 420);
          }, 420);
      }
      return { ok: true, data: state };
    },
  };
  window.addEventListener("DOMContentLoaded", () => {
    function sync() {
      reduced.checked =
        reducedQuery.matches || document.querySelector("#motion").checked;
      reduced.disabled = reducedQuery.matches;
    }
    reducedQuery.addEventListener("change", sync);
    sync();
  });
})();
