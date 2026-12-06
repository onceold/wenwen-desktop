const {
  app,
  shell,
  safeStorage,
  BrowserWindow,
  ipcMain,
  session,
  screen,
  powerMonitor,
  dialog,
  Tray,
  Menu,
  nativeTheme,
} = require("electron");
const {
  PetState,
  visiblePosition,
} = require("../../packages/core-services/pet-state.cjs");
const {
  PresenceCycle,
} = require("../../packages/core-services/presence-cycle.cjs");
const {
  MotionPlanner,
} = require("../../packages/core-services/motion-planner.cjs");
const { BackgroundRuntime } = require("./background.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  moduleStorage,
} = require("../../packages/core-services/module-storage.cjs");
const {
  Store,
  ModuleHost,
  inQuietHours,
  checkAction,
  dayOf,
  EventEmitter,
} = require("../../packages/core-services/index.cjs");
app.disableHardwareAcceleration();
const root = app.isPackaged
  ? path.dirname(app.getPath("exe"))
  : path.resolve(__dirname, "../..");
const smoke = process.argv.includes("--smoke");
if (smoke) app.commandLine.appendSwitch("use-fake-device-for-media-stream");
const backgroundStart = process.argv.includes("--background");
const chatSmoke = smoke && process.argv.includes("--chat-smoke");
const artifacts =
  smoke && process.env.WENWEN_SMOKE_OUTPUT
    ? path.resolve(process.env.WENWEN_SMOKE_OUTPUT)
    : path.join(root, "artifacts");
if (chatSmoke) fs.mkdirSync(artifacts, { recursive: true });
const data = chatSmoke
  ? fs.mkdtempSync(path.join(artifacts, "chat-run-"))
  : smoke
    ? path.join(artifacts, "smoke-runtime")
    : path.join(root, "runtime");
for (const dir of [
  data,
  path.join(data, "session"),
  path.join(data, "logs"),
  path.join(data, "crashes"),
])
  fs.mkdirSync(dir, { recursive: true });
app.setPath("userData", data);
app.setPath("sessionData", path.join(data, "session"));
app.setPath("crashDumps", path.join(data, "crashes"));
app.setAppLogsPath(path.join(data, "logs"));
app.commandLine.appendSwitch("disk-cache-dir", path.join(data, "cache"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      fs.writeFileSync(path.join(data, "startup-error.txt"), String(e.stack));
      dialog.showErrorBox(
        "问问启动失败",
        "请检查软件目录是否可写，或查看 runtime 中的错误记录。原数据不会被覆盖。",
      );
      app.exit(1);
    });
}
let chat,
  modelSettings,
  chatTick,
  lastInviteAttempt = 0,
  previousLine = "",
  lastConversationAt = 0;
let chatWindow, memory;
const { beside } = require("./placement.cjs");
let toolsWindow,
  toolsPage = "",
  pendingMessage = "";
function placeTools() {
  if (!toolsWindow || !toolsPage || !pet) return;
  const a = pet.getBounds(),
    area = screen.getDisplayMatching(a).workArea;
  toolsWindow.setBounds(
    beside(
      a,
      area,
      ...(toolsPage === "actions" ? [352, 472, 0] : [198, 226, 48]),
    ),
  );
}
function hideTools() {
  toolsPage = "";
  toolsWindow?.hide();
}
function showTools(page) {
  if (!pet?.isVisible()) throw Error("请先显示桌宠");
  toolsPage = page;
  if (!toolsWindow) {
    toolsWindow = create("tools", {
      width: 198,
      height: 226,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "问问菜单",
    });
    toolsWindow.once("ready-to-show", () => {
      if (toolsPage && pet?.isVisible()) {
        placeTools();
        toolsWindow.show();
        publish();
      }
    });
    toolsWindow.on("closed", () => {
      toolsWindow = null;
      toolsPage = "";
      publish();
    });
    toolsWindow.on("blur", () => {
      if (!voiceHost.isOpen() && toolsPage) {
        hideTools();
        publish();
      }
    });
  } else {
    placeTools();
    toolsWindow.show();
  }
}

function memoryStore() {
  if (!memory)
    memory =
      new (require("../../packages/core-services/memory.cjs").MemoryStore)(
        path.join(data, "memory"),
      );
  return memory;
}
let voiceHost;
let main,
  pet,
  store,
  host,
  background,
  quitting = false,
  queue = Promise.resolve();
const bus = new EventEmitter();
const petState = new PetState((state) => {
  bus.emit("pet.changed", structuredClone(state));
  if (host && store) publish();
});
const {
  fallStep,
  movePetWindow,
  travelStep,
  groundPosition,
  dragPosition,
} = require("../../packages/core-services/pet-travel.cjs");
let iconInteraction = null;
let petTick, positionTimer, travelTick;
let travel = { direction: -1, phase: "idle" };
const {
  PlayfulPet,
  question,
} = require("../../packages/core-services/playful-pet.cjs");
const playful = new PlayfulPet();
let caughtRunning = false;
let restUntil = 0;
function interruptPlay() {
  motionPlanner?.cancel();
  const waiting = playful.round?.phase === "waiting";
  playful.round = null;
  caughtRunning = false;
  restUntil = 0;
  if (chat?.isInvitation) chat.cancel();
  petState.clearInvitation();
  if (waiting) petState.say("", 0);
}
function recordInviteOutcome(ignored) {
  const usage = store.state.usage;
  // A response breaks a streak of one. Two misses pause invitations for the day.
  if (!ignored && usage.ignored !== 1) return;
  usage.ignored = ignored ? usage.ignored + 1 : 0;
  try {
    store.save();
  } catch (error) {
    // Keep the current session's count, including on the next successful save.
    console.error("邀请回应暂未保存", error.code || error.name);
  }
}
let dragging = null;
let petReducedMotion = false;
let air = { phase: "ground", grip: "body" },
  fallY,
  fallSpeed = 0,
  landedUntil = 0;
let travelBlocked = false,
  travelMode,
  travelX,
  travelAt = 0,
  edgeUntil = 0;
function resetTravel() {
  travelMode = undefined;
  travel = { ...travel, phase: "idle" };
}
let motionPlanner;
let motionStatus = "";
const presence = new PresenceCycle((input) => host.evaluate("autonomy", input));

const html = (name) => path.join(__dirname, "renderer", name + ".html");
function snapshot(recipient) {
  const now = new Date();
  const petSnapshot = petState.get();
  if (recipient && recipient === toolsWindow)
    return {
      petState: { active: petSnapshot.active },
      modules: host.list().map(({ id, status }) => ({ id, status })),
      petMotion: presence.manual
        ? presence.mode
        : store.state.aiMotion
          ? "auto"
          : "idle",
      motionStatus,
      toolsPage,
      reduced: petReducedMotion,
    };
  return {
    chat: chat
      ? {
          messages: recipient && recipient === chatWindow ? chat.messages : [],
          pending:
            recipient &&
            recipient === chatWindow &&
            !chat.isInvitation &&
            (chat.controller || chat.error)
              ? pendingMessage
              : "",
          searching: !!chat.searching,
          busy: !!chat.controller && !chat.isInvitation,
          error: chat.error,
          followupDay: store.state.followupDay,
          late: now.getHours() >= 22 || now.getHours() < 7,
          config: modelSettings.public(),
        }
      : null,
    version: app.getVersion(),
    settings: store.state.settings,
    usage:
      store.state.usage.day === dayOf(now)
        ? store.state.usage
        : {
            day: dayOf(now),
            count: 0,
            lastAt: store.state.usage.lastAt,
            ignored: 0,
          },
    modules: host.list(),
    invitation: petSnapshot.text ? petState.invitation : null,
    bubble: petSnapshot.text,
    petState: petSnapshot,
    petTravel: travel,
    guessId: playful.round?.phase === "waiting" ? playful.round.id : null,
    petAir: air,
    iconInteraction,
    petMotion: presence.manual
      ? presence.mode
      : store.state.aiMotion === true
        ? "auto"
        : "idle",
    interactionBusy:
      !!chatWindow?.isVisible() || !!voiceHost?.isOpen() || !!toolsPage,
    motionStatus,
    toolsPage,
    reduced: petReducedMotion,
    systemReduced: nativeTheme.prefersReducedMotion,
    petVisible: !!pet && !pet.isDestroyed() && pet.isVisible(),
    rule: checkAction(store.state, { action: "soft_nudge", confidence: 1 }),
    dataPath: data,
    background: {
      supported: !!background?.tray,
      mainVisible: !!main && !main.isDestroyed() && main.isVisible(),
    },
  };
}
function publish() {
  for (const w of [main, pet, chatWindow, toolsWindow])
    if (w && !w.isDestroyed())
      w.webContents.send("treehole:state", snapshot(w));
}
function create(name, options) {
  const w = new BrowserWindow({
    icon: path.join(__dirname, "assets", "wenwen.ico"),
    ...options,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.loadFile(html(name));
  return w;
}
function openChat() {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.show();
    chatWindow.focus();
    return;
  }
  const bounds = pet.getBounds(),
    area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(400, area.width),
    height = Math.min(520, area.height);
  const { x, y } = beside(bounds, area, width, height, 0);
  chatWindow = create("chat", {
    width,
    height,
    x,
    y,
    show: false,
    resizable: true,
    alwaysOnTop: true,
    title: "和问问聊聊",
    minWidth: Math.min(360, width),
    minHeight: Math.min(420, height),
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#ffffff", symbolColor: "#203856", height: 47 },
    backgroundColor: "#f5f8fe",
  });
  chatWindow.once("ready-to-show", () => {
    chatWindow.show();
    chatWindow.focus();
  });
  const stopSearch = () => {
    if (chat.searching) chat.cancel();
  };
  chatWindow.on("hide", stopSearch);
  chatWindow.on("minimize", stopSearch);
  chatWindow.on("closed", () => {
    stopSearch();
    chatWindow = null;
  });
}
function submit(id, c, followup = false, now = new Date()) {
  if (!host.list().some((m) => m.id === id && m.status === "running"))
    return { allowed: false, reason: "模块未运行" };
  if (!c || typeof c !== "object" || Array.isArray(c))
    return { allowed: false, reason: "候选动作无效" };
  if (
    c.text !== undefined &&
    (typeof c.text !== "string" || c.text.length > 120)
  )
    return { allowed: false, reason: "文案过长或无效" };
  if (
    !["nothing", "idle_animation"].includes(c.action) &&
    (!pet?.isVisible() ||
      !host
        .list()
        .some((m) => m.id === "pet-presence" && m.status === "running"))
  )
    return { allowed: false, reason: "桌宠未展示" };
  const result = checkAction(store.state, c, now);
  store.audit("action.checked", {
    module: id,
    action: c.action,
    allowed: result.allowed,
    reason: result.reason,
  });
  if (result.allowed && !["nothing", "idle_animation"].includes(c.action)) {
    if (!store.recordInterruption(now, followup))
      return { allowed: false, reason: "回访约定已失效" };
    const kind = followup
      ? "followup"
      : id === "chat-invitation"
        ? "chat"
        : null;
    petState.say(c.text || "要不要站起来活动一下？", 8000, kind);
    publish();
  }
  return result;
}
const {
  zhihuIntent,
} = require("../../packages/core-services/zhihu-intent.cjs");
function sendConversation(payload) {
  if (chat.isInvitation) chat.cancel();
  if (chat.controller) throw Error("正在回复，请稍候或停止");
  if (typeof payload !== "string" || !payload.trim() || payload.length > 2000)
    throw Error("请输入 1–2000 字");
  const intent = zhihuIntent(payload);
  if (!intent && !modelSettings.public().ready)
    throw Error("此版本尚未连接问问内置服务");
  interruptPlay();
  lastConversationAt = Date.now();
  recordInviteOutcome(false);
  pendingMessage = intent ? "" : payload;
  if (intent) {
    void chat.replyZhihu(payload, intent);
    return;
  }
  let memories = [];
  try {
    memories = memoryStore().context(payload);
  } catch {
    /* Keep chat available if the local database cannot be opened. */
  }
  void chat.reply(payload, memories).catch(() => {
    chat.error = "模型配置不可用，请重新保存";
    publish();
  });
}
async function start() {
  store = new Store(data);
  modelSettings =
    new (require("../../packages/core-services/model-settings.cjs").ModelSettings)(
      data,
      safeStorage,
    );
  const searchZhihu =
    require("../../packages/core-services/zhihu-search.cjs").createZhihuSearch({
      fetch: (url, options) =>
        session.fromPartition("wenwen-zhihu").fetch(url.href, options),
    });
  chat =
    new (require("../../packages/core-services/conversation.cjs").Conversation)(
      {
        searchZhihu,
        getConfig: () => modelSettings.get(),
        fetch: (url, options) => session.defaultSession.fetch(url, options),
        onChange: () => {
          if (chat && !chat.controller && !chat.error) pendingMessage = "";
          if (host) publish();
        },
      },
    );

  motionPlanner = new MotionPlanner(presence, {
    getConfig: () => modelSettings.get(),
    fetch: (url, options) => session.defaultSession.fetch(url, options),
  });
  host = new ModuleHost((id) => ({
    apiVersion: 1,
    storage: moduleStorage(data, id),
    settings: { get: () => structuredClone(store.state.settings) },
    policy: { check: (c) => checkAction(store.state, c) },
    actions: { submit: (c) => submit(id, c) },
    events: {
      subscribe: (event, fn) => {
        if (!["settings.changed", "pet.changed"].includes(event))
          throw Error("未知事件");
        const safe = (p) => {
          try {
            fn(p);
          } catch {
            store.audit("module.event.error", { module: id });
          }
        };
        bus.on(event, safe);
        return () => bus.off(event, safe);
      },
    },
    logger: {
      info: (event) =>
        store.audit("module.info", {
          module: id,
          message: String(event).slice(0, 100),
        }),
    },
  }));
  for (const m of require("../../packages/modules/registry.cjs"))
    host.register(m);
  await host.startAll(store.state.disabledModules);
  petState.setActive(
    host.list().some((m) => m.id === "pet-presence" && m.status === "running"),
  );
  session.defaultSession.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  voiceHost = require("./voice-window.cjs").createVoiceHost((text) => {
    if (smoke) throw Error("测试录音已转写，未发送");
    sendConversation(text);
    openChat();
    setImmediate(hideTools);
  });
  for (const event of ["suspend", "lock-screen"])
    powerMonitor.on(event, voiceHost.close);
  main = create("index", {
    show: !backgroundStart,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#ffffff", symbolColor: "#203856", height: 63 },
    width: 1180,
    height: 820,
    minWidth: 980,
    minHeight: 700,
    backgroundColor: "#f5f8fe",
    title: "问问 · 陪伴工作台",
  });
  const zhihuAccount = require("./zhihu-account.cjs").createZhihuAccount(main);
  const zhihuCheck = require("./zhihu-check.cjs").createZhihuCheck(
    main,
    searchZhihu,
  );
  const areas = () =>
    [
      screen.getPrimaryDisplay(),
      ...screen
        .getAllDisplays()
        .filter((d) => d.id !== screen.getPrimaryDisplay().id),
    ].map((d) => d.workArea);
  const positionStore = moduleStorage(data, "host-pet-window");
  const position = visiblePosition(positionStore.get("position"), areas());
  pet = create("pet", {
    width: 230,
    height: 270,
    ...position,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
  });
  const savePosition = () => {
    if (!pet || pet.isDestroyed()) return;
    const [x, y] = pet.getPosition();
    try {
      positionStore.set("position", { x, y });
    } catch {
      store.audit("pet.position.save.failed");
    }
  };
  pet.on("moved", () => {
    placeTools();
    clearTimeout(positionTimer);
    positionTimer = setTimeout(savePosition, 300);
  });
  const repairPosition = () => {
    if (!pet || pet.isDestroyed()) return;
    const [x, y] = pet.getPosition();
    const next = visiblePosition({ x, y }, areas());
    movePetWindow(pet, next.x, next.y);
    placeTools();
  };
  for (const event of [
    "display-added",
    "display-removed",
    "display-metrics-changed",
  ])
    screen.on(event, repairPosition);
  app.once("will-quit", () => {
    clearTimeout(positionTimer);
    savePosition();
    for (const event of [
      "display-added",
      "display-removed",
      "display-metrics-changed",
    ])
      screen.off(event, repairPosition);
  });
  travelTick = setInterval(() => {
    const now = Date.now();
    if (petState.invitation && inQuietHours(store.state.settings)) {
      petState.clearInvitation();
    } else if (petState.invitation && now >= petState.until) {
      playful.lastOutcome = "聊天邀请未回应";
      recordInviteOutcome(true);
      petState.clearInvitation();
    }
    if (playful.round) {
      const r = playful.round;
      const settings = store.state.settings;
      if (
        !pet?.isVisible() ||
        !petState.active ||
        petReducedMotion ||
        nativeTheme.prefersReducedMotion ||
        !host
          .list()
          .some((m) => m.id === "autonomy" && m.status === "running") ||
        (r.kind === "guess" &&
          (!settings.proactiveEnabled ||
            settings.silentDay === dayOf(new Date())))
      ) {
        interruptPlay();
        resetTravel();
        petState.set("idle");
      } else {
        const step = playful.step(now);
        if (step?.timeout) {
          recordInviteOutcome(true);
          petState.say("", 0);
        } else if (step) {
          const b = pet.getBounds(),
            area = screen.getDisplayMatching(b).workArea;
          movePetWindow(
            pet,
            Math.max(area.x, Math.min(step.x, area.x + area.width - b.width)),
            groundPosition(area, step.mode),
          );
          if (
            travel.direction !== step.direction ||
            petState.mode !== step.mode
          ) {
            travel = {
              direction: step.direction,
              phase: step.mode === "run" ? "running" : "idle",
            };
            petState.set(step.mode);
          }
          if (!playful.round) {
            restUntil = now + 1800;
            if (step.text) petState.say(step.text, 1800);
          }
        }
        return;
      }
    }
    const state = petState.get();
    if (pet && !pet.isDestroyed() && pet.isVisible() && dragging) {
      const next = dragPosition(
        dragging.origin,
        dragging.cursor,
        screen.getCursorScreenPoint(),
        areas(),
      );
      movePetWindow(pet, next.x, next.y);
      placeTools();
      travelAt = now;
      return;
    }
    if (
      pet &&
      !pet.isDestroyed() &&
      pet.isVisible() &&
      air.phase === "falling"
    ) {
      const b = pet.getBounds();
      const ground = groundPosition(
        screen.getDisplayMatching(b).workArea,
        state.mode,
      );
      const reduced = nativeTheme.prefersReducedMotion || petReducedMotion;
      const next = fallStep(
        fallY,
        fallSpeed,
        ground,
        reduced ? 0.05 : (now - travelAt) / 1000,
      );
      fallY = reduced ? ground : next.y;
      fallSpeed = next.speed;
      movePetWindow(pet, b.x, fallY);
      travelAt = now;
      if (next.landed || reduced) {
        air = { phase: "landing", grip: "body" };
        landedUntil = now + 400;
        publish();
      }
      return;
    }
    if (
      iconInteraction &&
      pet &&
      !pet.isDestroyed() &&
      pet.isVisible() &&
      state.active &&
      ["hug-icon", "nibble-icon"].includes(state.mode) &&
      !dragging
    ) {
      const t = petReducedMotion
        ? 1
        : Math.min(1, (now - iconInteraction.started) / 900);
      const ease = t * t * (3 - 2 * t);
      movePetWindow(
        pet,
        Math.round(
          iconInteraction.from.x +
            (iconInteraction.to.x - iconInteraction.from.x) * ease,
        ),
        Math.round(
          iconInteraction.from.y +
            (iconInteraction.to.y - iconInteraction.from.y) * ease,
        ),
      );
      travelAt = now;
      return;
    }
    if (air.phase === "landing") {
      travelAt = now;
      if (now < landedUntil) return;
      air = { phase: "ground", grip: "body" };
      resetTravel();
      if (caughtRunning && pet?.isVisible() && state.active) {
        caughtRunning = false;
        const reaction = playful.catchReaction(now);
        if (reaction === "sway") {
          restUntil = now + 800;
          petState.set("sway");
        } else petState.say(reaction, 2400);
      }
      publish();
    }
    if (pet && !pet.isDestroyed() && pet.isVisible()) {
      const b = pet.getBounds();
      const y = groundPosition(
        screen.getDisplayMatching(b).workArea,
        state.mode,
      );
      if (b.y !== y) movePetWindow(pet, b.x, y);
    }
    const enabled =
      pet &&
      !pet.isDestroyed() &&
      pet.isVisible() &&
      state.active &&
      !toolsPage &&
      !travelBlocked &&
      !nativeTheme.prefersReducedMotion &&
      host.list().some((m) => m.id === "autonomy" && m.status === "running");
    const mode = enabled ? state.mode : "idle";
    if (mode !== travelMode) {
      travelMode = mode;
      travel = { ...travel, phase: mode === "run" ? "running" : "idle" };
      if (mode === "run") {
        const b = pet.getBounds(),
          a = screen.getDisplayMatching(b).workArea;
        if (b.x <= a.x + 90) travel.direction = 1;
        else if (b.x >= a.x + a.width - b.width - 90) travel.direction = -1;
        travelX = b.x;
      }
      publish();
    }
    const seconds = travelAt ? (now - travelAt) / 1000 : 0;
    travelAt = now;
    if (travel.phase === "braking" && now >= edgeUntil) {
      travel = { ...travel, phase: "stopped" };
      publish();
    }
    if (mode !== "run" || travel.phase !== "running") return;
    const bounds = pet.getBounds();
    if (Math.abs(bounds.x - Math.round(travelX)) > 1) travelX = bounds.x;
    const next = travelStep(
      travelX,
      travel.direction,
      screen.getDisplayMatching(bounds).workArea,
      bounds.width,
      seconds,
    );
    travelX = next.x;
    movePetWindow(pet, Math.round(next.x), bounds.y);
    if (next.stopped) {
      travel = { ...travel, phase: "braking" };
      edgeUntil = now + 650;
      publish();
    }
  }, 30);
  function motionPauseReason() {
    if (
      quitting ||
      !pet?.isVisible() ||
      !petState.active ||
      !host.list().some((m) => m.id === "autonomy" && m.status === "running")
    )
      return "桌宠已暂停";
    if (presence.manual || store.state.aiMotion !== true)
      return "选「AI 自主」联网安排动作，最短间隔 90 秒";
    if (petReducedMotion || nativeTheme.prefersReducedMotion)
      return "减动中，AI 动作已暂停";
    if (!modelSettings.public().ready) return "请先在工作台配置模型";
    try {
      if (!["active", "idle"].includes(powerMonitor.getSystemIdleState(180)))
        return "锁屏时暂停";
    } catch {
      return "暂时无法判断锁屏状态";
    }
    return "";
  }
  function motionBusy() {
    return !!(
      dragging ||
      air.phase !== "ground" ||
      playful.round ||
      petState.get().text ||
      chatWindow?.isVisible() ||
      voiceHost.isOpen() ||
      chat.controller ||
      Date.now() < restUntil
    );
  }
  let lastStatusKey = "";
  function runMotionTick(now = performance.now()) {
    const active = host
      .list()
      .some((m) => m.id === "pet-presence" && m.status === "running");
    if (petState.active !== active) petState.setActive(active);
    const reason = motionPauseReason();
    const busy = motionBusy();
    if (reason || busy) motionPlanner.cancel();
    else if (!smoke || process.argv.includes("--motion-smoke")) {
      void motionPlanner.refresh(
        now,
        new Date().getHours(),
        () => !motionPauseReason() && !motionBusy(),
      );
    }
    const mode = presence.tick({
      visible: !!pet?.isVisible(),
      enabled:
        active &&
        host.list().some((m) => m.id === "autonomy" && m.status === "running"),
      ai: !reason,
      blocked: busy || travelBlocked || !!toolsPage,
      now,
    });
    motionStatus =
      reason || (busy ? "互动结束后继续 AI 动作" : motionPlanner.status);
    if (active && !playful.round && Date.now() >= restUntil)
      petState.set(
        ["hug-icon", "nibble-icon"].includes(mode) && !iconInteraction
          ? "idle"
          : mode,
      );
    const statusKey = [
      busy,
      !!chatWindow?.isVisible(),
      motionStatus,
      Math.floor(Date.now() / 60000),
      nativeTheme.prefersReducedMotion,
    ].join();
    if (statusKey !== lastStatusKey) {
      lastStatusKey = statusKey;
      publish();
    }
  }
  petTick = setInterval(runMotionTick, 1000);
  pet.once("ready-to-show", () => {
    if (!backgroundStart) pet.showInactive();
  });
  pet.on("close", () => {
    pet = null;
  });
  background = new BackgroundRuntime({
    app,
    Tray,
    Menu,
    main,
    pet,
    icon: path.join(__dirname, "assets", "wenwen.ico"),
    isQuitting: () => quitting,
    onChange: publish,
    onBackground: () => {
      hideTools();
      chatWindow?.hide();
      voiceHost.close();
    },
  });
  background.start();
  main.on("hide", () => {
    if (petState.invitation)
      petState.holdInvitation(petState.invitation.id, main.id, false);
  });
  pet.on("hide", () => {
    hideTools();
    interruptPlay();
    chatWindow?.hide();
    dragging = null;
    iconInteraction = null;
    air = { phase: "ground", grip: "body" };
    presence.reset();
    resetTravel();
    petState.set("idle");
  });
  const pausePresence = () => {
    hideTools();
    interruptPlay();
    presence.reset();
    resetTravel();
    petState.set("idle");
  };
  powerMonitor.on("lock-screen", pausePresence);
  powerMonitor.on("suspend", pausePresence);
  powerMonitor.on("resume", pausePresence);
  app.once("will-quit", () => {
    powerMonitor.off("lock-screen", pausePresence);
    powerMonitor.off("suspend", pausePresence);
    powerMonitor.off("resume", pausePresence);
  });
  const canInvite = (now = new Date()) =>
    !quitting &&
    !toolsPage &&
    !chatWindow?.isVisible() &&
    !voiceHost.isOpen() &&
    !petState.invitation &&
    !playful.round &&
    !dragging &&
    air.phase === "ground" &&
    !petState.get().text &&
    !!pet?.isVisible() &&
    petState.active &&
    host.list().some((m) => m.id === "autonomy" && m.status === "running") &&
    checkAction(store.state, { action: "ask_to_listen", confidence: 1 }, now)
      .allowed;
  function readIdleSeconds(monitor) {
    try {
      if (["active", "idle"].includes(monitor.getSystemIdleState(180))) {
        const seconds = monitor.getSystemIdleTime();
        if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 900)
          return seconds;
      }
    } catch {}
    return null;
  }
  function runChatTick(
    now = new Date(),
    idleMonitor = powerMonitor,
    clock = () => new Date(),
  ) {
    store.expireFollowup(now);
    if (
      chat.controller ||
      now.getTime() - lastConversationAt < 120000 ||
      !canInvite(now)
    )
      return;
    const idleSeconds = readIdleSeconds(idleMonitor);
    if (idleSeconds === null) return;
    if (store.state.followupDay === dayOf(now)) {
      submit(
        "autonomy",
        {
          action: "ask_to_listen",
          confidence: 1,
          text: "昨天约好来问候你。今天过得怎么样？有空再聊。",
        },
        true,
        now,
      );
      return;
    }
    if (
      !modelSettings.public().ready ||
      motionPlanner.client.controller ||
      now.getTime() - lastInviteAttempt < 120000
    )
      return;
    lastInviteAttempt = now.getTime();
    return chat
      .invite(
        {
          idleSeconds,
          hour: now.getHours(),
          chatInvitations: host
            .list()
            .some((m) => m.id === "chat-invitation" && m.status === "running"),
          lastOutcome: playful.lastOutcome,
          previousLine,
        },
        () =>
          canInvite(clock()) &&
          readIdleSeconds(idleMonitor) !== null &&
          store.state.followupDay !== dayOf(clock()),
        (c) => {
          if (["pass", "guess"].includes(c.action)) {
            const b = pet.getBounds();
            if (
              presence.manual ||
              performance.now() < presence.nextAt ||
              petReducedMotion ||
              nativeTheme.prefersReducedMotion ||
              !playful.start(
                c.action,
                b,
                screen.getDisplayMatching(b).workArea,
                Date.now(),
              )
            )
              return { allowed: false };
            presence.pauseAfterPlay(performance.now());
            if (c.action === "pass") {
              playful.lastOutcome = "自己路过";
              return { allowed: true };
            }
            const result = submit("autonomy", {
              action: "ask_to_listen",
              confidence: c.confidence,
              text: question,
            });
            if (!result.allowed) interruptPlay();
            return result;
          }
          if (c.text.trim() === previousLine) return { allowed: false };
          const greeting = c.action === "greet";
          const candidate = greeting
            ? { ...c, action: "soft_nudge" }
            : host.evaluate("chat-invitation", c);
          if (candidate.action === "nothing") return { allowed: false };
          const result = submit(
            greeting ? "autonomy" : "chat-invitation",
            candidate,
            false,
            clock(),
          );
          if (result.allowed) {
            previousLine = c.text.trim();
            playful.lastOutcome = greeting
              ? "说了一句气泡问候"
              : "发出了聊天邀请";
          }
          return result;
        },
      )
      .catch(() => {});
  }
  chatTick = setInterval(() => {
    if (smoke) return;
    try {
      runChatTick();
    } catch (error) {
      console.error("主动调度未完成", error.code || error.name);
    }
  }, 30000);
  powerMonitor.on("suspend", () => chat.cancel());
  powerMonitor.on("lock-screen", () => chat.cancel());
  ipcMain.handle("treehole:command", (event, command, payload) => {
    const run = async () => {
      if (quitting)
        return {
          ok: false,
          error: { code: "APP_CLOSING", message: "问问正在退出" },
        };
      const sender = [main, pet, chatWindow, toolsWindow].find(
        (w) => w && !w.isDestroyed() && w.webContents === event.sender,
      );
      if (
        !sender ||
        event.senderFrame !== event.sender.mainFrame ||
        pathToFileURL(
          html(
            sender === main
              ? "index"
              : sender === pet
                ? "pet"
                : sender === chatWindow
                  ? "chat"
                  : "tools",
          ),
        ).href !== event.senderFrame.url
      )
        throw Error("拒绝未经授权的请求");
      try {
        if (
          sender === toolsWindow &&
          (![
            "snapshot",
            "voice-open",
            "voice-release",
            "voice-cancel",
            "voice-outside",
            "reduce",
            "tools",
            "show-main",
            "chat-open",
            "pet-mode",
          ].includes(command) ||
            (!sender.isVisible() && command !== "snapshot"))
        )
          throw Error("菜单请求无效");
        switch (command) {
          case "tools":
            if (sender !== pet && sender !== toolsWindow)
              throw Error("请从桌宠打开菜单");
            if (payload === "close" || (payload === "toggle" && toolsPage))
              hideTools();
            else showTools(payload === "actions" ? "actions" : "menu");
            break;
          case "reduce":
            if (
              (sender !== main && sender !== toolsWindow) ||
              typeof payload !== "boolean"
            )
              throw Error("减动参数无效");
            petReducedMotion = payload;
            pet.webContents.send("treehole:reduce", payload);
            break;
          case "model-settings":
            if (sender !== chatWindow) throw Error("请从聊天打开模型设置");
            chatWindow.hide();
            background.showMain();
            main.webContents.send("treehole:model-settings");
            break;
          case "voice-outside":
            if (sender !== toolsWindow && sender !== pet)
              throw Error("录音参数无效");
            voiceHost.outside(payload === true);
            break;
          case "zhihu-account-cancel":
          case "zhihu-account-status":
          case "zhihu-account-login":
          case "zhihu-account-logout":
            if (sender !== main || !main.isVisible() || main.isMinimized())
              throw Error("请在工作台管理知乎账号");
            return { ok: true, data: await zhihuAccount(command) };
          case "zhihu-check":
          case "zhihu-open":
          case "zhihu-stop":
            return {
              ok: true,
              data: await zhihuCheck(command, payload, sender),
            };
          case "voice-open":
            if (
              (sender !== pet && sender !== toolsWindow) ||
              !pet.isVisible() ||
              !sender.isVisible() ||
              sender.isMinimized()
            )
              throw Error("请在桌宠菜单按住说话");
            interruptPlay();
            voiceHost.open(sender);
            break;
          case "voice-release":
          case "voice-cancel":
            if (sender !== pet && sender !== toolsWindow)
              throw Error("只允许桌宠结束录音");
            if (command === "voice-release") voiceHost.release();
            else voiceHost.close();
            break;
          case "invitation-hold":
          case "invitation-respond": {
            if (
              ![main, pet].includes(sender) ||
              !sender.isVisible() ||
              !pet?.isVisible() ||
              !Number.isSafeInteger(payload?.id)
            )
              break;
            if (inQuietHours(store.state.settings)) {
              petState.clearInvitation();
              break;
            }
            if (command === "invitation-hold") {
              if (typeof payload.hold === "boolean")
                petState.holdInvitation(payload.id, sender.id, payload.hold);
              break;
            }
            if (!["accept", "decline"].includes(payload.choice)) break;
            const opener = petState.takeInvitation(payload.id);
            if (!opener) break;
            playful.lastOutcome =
              payload.choice === "accept" ? "接受了聊天邀请" : "这次不想聊";
            recordInviteOutcome(false);
            if (payload.choice === "accept") {
              chat.acceptInvitation(opener);
              lastConversationAt = Date.now();
              openChat();
            }
            break;
          }
          case "chat-open":
            if (![pet, main, toolsWindow].includes(sender))
              throw Error("请从首页或桌宠打开聊天");
            hideTools();
            interruptPlay();
            openChat();
            break;
          case "memory-list":
            if (sender !== main) throw Error("请在工作台管理记忆");
            return { ok: true, data: memoryStore().list() };
          case "memory-save":
            if (sender !== main && !(sender === chatWindow && !payload?.id))
              throw Error("无法保存记忆");
            memoryStore().save(
              payload,
              sender === chatWindow ? "聊天确认" : "手动新增",
            );
            if (payload.id) chat.invalidateHistory();
            break;
          case "memory-import": {
            if (sender !== main) throw Error("请在工作台导入记忆");
            const selection = await dialog.showOpenDialog(main, {
              title: "选择旧版本 runtime/memory/memory.sqlite",
              properties: ["openFile"],
              filters: [{ name: "SQLite 记忆库", extensions: ["sqlite"] }],
            });
            if (
              !selection.canceled &&
              memoryStore().importFile(selection.filePaths[0]) > 0
            )
              chat.invalidateHistory();
            break;
          }
          case "memory-delete":
            if (sender !== main) throw Error("请在工作台删除记忆");
            memoryStore().remove(payload);
            chat.invalidateHistory();
            break;
          case "model-save":
            if (sender !== main) throw Error("请在工作台配置模型");
            modelSettings.save(payload);
            motionPlanner.forget();
            interruptPlay();
            pendingMessage = "";
            chat.clear();
            break;
          case "chat-zhihu-open":
            if (
              sender !== chatWindow ||
              !sender.isVisible() ||
              !chat.hasSource(payload)
            )
              throw Error("该知乎来源已失效");
            await shell.openExternal(payload);
            break;
          case "chat-send":
            if (
              sender !== chatWindow ||
              !sender.isVisible() ||
              sender.isMinimized()
            )
              throw Error("请在聊天窗口发送消息");
            sendConversation(payload);
            break;
          case "chat-finish":
            if (
              sender !== chatWindow ||
              !["finish", "followup"].includes(payload)
            )
              throw Error("请从聊天窗口结束本次对话");
            if (payload === "followup") store.scheduleFollowup();
            lastConversationAt = Date.now();
            pendingMessage = "";
            chat.clear();
            chatWindow.hide();
            break;
          case "followup-cancel":
            if (sender !== chatWindow) throw Error("请从聊天窗口撤销回访");
            store.cancelFollowup();
            break;
          case "chat-stop":
            if (sender !== chatWindow) throw Error("请在聊天窗口停止");
            chat.cancel();
            break;
          case "chat-clear":
            if (sender !== chatWindow) throw Error("请在聊天窗口清空");
            pendingMessage = "";
            chat.clear();
            break;
          case "snapshot":
            return { ok: true, data: snapshot(sender) };
          case "settings":
            interruptPlay();
            chat.cancel();
            store.updateSettings(payload);
            bus.emit("settings.changed", structuredClone(store.state.settings));
            store.audit("settings.updated");
            break;
          case "module": {
            if (
              !payload ||
              typeof payload.id !== "string" ||
              typeof payload.enabled !== "boolean"
            )
              throw Error("模块参数无效");
            const invitationsOnly = payload.id === "chat-invitation";
            if (invitationsOnly) {
              if (!payload.enabled) {
                if (chat.isInvitation) chat.cancel();
                if (petState.invitation?.kind === "chat")
                  petState.clearInvitation();
              }
            } else {
              interruptPlay();
              chat.cancel();
              if (!payload.enabled) voiceHost.close();
            }
            if (payload.enabled) await host.enable(payload.id);
            else await host.disable(payload.id);
            store.state.disabledModules = host
              .list()
              .filter((m) => m.status !== "running")
              .map((m) => m.id);
            store.save();
            if (invitationsOnly) break;
            presence.reset();
            petState.setActive(
              host
                .list()
                .some((m) => m.id === "pet-presence" && m.status === "running"),
            );
            break;
          }
          case "pet-guess":
            if (
              sender !== pet ||
              !pet.isVisible() ||
              !playful.guess(payload?.id, payload?.choice, Date.now())
            )
              break;
            recordInviteOutcome(false);
            petState.say("", 0);
            break;
          case "pet-drag":
            iconInteraction = null;
            if (
              sender !== pet ||
              ![true, false, "body", "tail", "ear"].includes(payload)
            )
              throw Error("拖动参数无效");
            if (payload && pet.isVisible()) {
              const running =
                travel.phase === "running" ||
                (petState.mode === "run" && air.phase === "ground");
              interruptPlay();
              caughtRunning = running;
              air = {
                phase: "held",
                grip: typeof payload === "string" ? payload : "body",
              };
              if (["tail", "ear"].includes(air.grip)) {
                const cursor = screen.getCursorScreenPoint();
                const next = visiblePosition(
                  { x: cursor.x - 115, y: cursor.y - 78 },
                  areas(),
                );
                movePetWindow(pet, next.x, next.y);
                placeTools();
              }
              dragging = {
                origin: pet.getBounds(),
                cursor: screen.getCursorScreenPoint(),
              };
              resetTravel();
            } else if (dragging) {
              dragging = null;
              fallY = pet.getBounds().y;
              fallSpeed = 0;
              travelAt = Date.now();
              air = { phase: "falling", grip: "body" };
              resetTravel();
            }
            break;
          case "pet-reduced-motion":
            if (sender !== pet || typeof payload !== "boolean")
              throw Error("动作参数无效");
            petReducedMotion = payload;
            break;
          case "pet-motion-blocked":
            if (sender !== pet || typeof payload !== "boolean")
              throw Error("动作参数无效");
            travelBlocked = payload;
            break;
          case "pet-hover":
            if (sender !== pet || typeof payload !== "boolean")
              throw Error("悬停参数无效");
            if (payload) petState.extend();
            break;
          case "pet-mode":
            interruptPlay();
            if (typeof payload !== "string") throw Error("动作参数无效");
            if (
              !host
                .list()
                .some((m) => m.id === "autonomy" && m.status === "running") ||
              !petState.active
            )
              throw Error("请先启用桌宠和自主行动模块");
            iconInteraction = null;
            if (["hug-icon", "nibble-icon"].includes(payload)) {
              const icons =
                await require("./desktop-icons.cjs").readDesktopIcons();
              const bounds = pet.getBounds();
              const targets = icons.map((icon) => {
                const point = screen.screenToDipPoint({
                  x: Math.round(icon.x + icon.width / 2),
                  y: Math.round(icon.y + Math.min(icon.height / 2, 32)),
                });
                return { name: icon.name, point };
              });
              targets.sort(
                (a, b) =>
                  Math.hypot(a.point.x - bounds.x, a.point.y - bounds.y) -
                  Math.hypot(b.point.x - bounds.x, b.point.y - bounds.y),
              );
              if (!targets.length)
                throw Error(
                  "没有找到可见桌面图标，请先显示 Windows 桌面图标后重试",
                );
              const target = targets[0];
              iconInteraction = {
                name: target.name,
                from: { x: bounds.x, y: bounds.y },
                to: { x: target.point.x - 76, y: target.point.y - 200 },
                started: Date.now(),
              };
              air = { phase: "ground", grip: "body" };
            }
            resetTravel();
            const repeated = petState.get().mode === payload;
            presence.choose(payload, performance.now());
            if (sender !== pet && repeated)
              pet.webContents.send("treehole:repeat", payload);
            hideTools();
            if ((store.state.aiMotion === true) !== (payload === "auto"))
              store.persist({ aiMotion: payload === "auto" });
            motionStatus = motionPauseReason() || motionPlanner.status;
            petState.say("", 0);
            petState.set(presence.mode);
            break;
          case "pet":
            if (typeof payload !== "boolean") throw Error("窗口参数无效");
            if (pet) {
              if (payload) pet.showInactive();
              else pet.hide();
            }
            break;
          case "preview":
            if (
              !host
                .list()
                .some((m) => m.id === "pet-presence" && m.status === "running")
            )
              throw Error("请先启用桌宠在场模块");
            petState.say("你好呀，今天也慢慢来。");
            break;
          case "autonomy-check": {
            // 只读评估；空闲信息由主体采样，不接受渲染器伪造。
            const rule = checkAction(store.state, {
              action: "ask_to_listen",
              confidence: 1,
            });
            let idleSeconds = -1,
              contextReliable = false;
            try {
              idleSeconds = powerMonitor.getSystemIdleTime();
              contextReliable = ["active", "idle"].includes(
                powerMonitor.getSystemIdleState(180),
              );
            } catch {}
            if (payload === "simulate-idle") idleSeconds = 300;
            const moduleRunning = host
              .list()
              .some((m) => m.id === "autonomy" && m.status === "running");
            const candidate = host.evaluate("autonomy", {
              proactiveEnabled: store.state.settings.proactiveEnabled,
              policyAllowed: rule.allowed,
              idleSeconds,
              contextReliable,
              risk: false,
            });
            return {
              ok: true,
              data: {
                candidate,
                moduleRunning,
                invitationsEnabled: host
                  .list()
                  .some(
                    (m) => m.id === "chat-invitation" && m.status === "running",
                  ),
                rule,
                idleSeconds,
                contextReliable,
                automatic: false,
              },
            };
          }
          case "check":
            return {
              ok: true,
              data: checkAction(store.state, {
                action: "soft_nudge",
                confidence: 1,
              }),
            };
          case "show-main":
            hideTools();
            background.showMain();
            break;
          case "background":
            background.hideAll();
            break;
          default:
            throw Error("未知命令");
        }
        publish();
        return { ok: true, data: snapshot(sender) };
      } catch (e) {
        store.audit("command.failed", {
          command: String(command).slice(0, 40),
        });
        return {
          ok: false,
          error: { code: "COMMAND_REJECTED", message: e.message },
        };
      }
    };
    // 网络等待不能占用串行队列，否则会阻塞取消与其他桌面操作。
    if (
      [
        "zhihu-account-login",
        "zhihu-account-cancel",
        "zhihu-account-status",
        "zhihu-account-logout",
        "zhihu-check",
        "zhihu-stop",
        "zhihu-open",
      ].includes(command)
    )
      return run();
    const task = queue.then(run);
    queue = task.catch(() => {});
    return task;
  });
  app.on("second-instance", () => {
    background.showMain();
  });
  if (smoke) {
    const suite = chatSmoke ? "chat-smoke" : "electron-smoke";
    await require("../../tests/" + suite + ".cjs")({
      app,
      main,
      pet,
      artifacts,
      background,
      host,
      backgroundStart,
      runChatTick,
      runMotionTick,
    });
  }
}
app.on("before-quit", (event) => {
  if (quitting || !host) return;
  event.preventDefault();
  quitting = true;
  motionPlanner?.cancel();
  voiceHost?.close();
  memory?.db.close();
  clearInterval(chatTick);
  chat?.cancel();
  clearInterval(petTick);
  clearInterval(travelTick);
  background?.dispose();
  host.stopAll().finally(() => app.quit());
});
app.on("window-all-closed", () => {
  if (!background?.tray) app.quit();
});
