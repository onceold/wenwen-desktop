const {
  app,
  BrowserWindow,
  ipcMain,
  session,
  screen,
  dialog,
  Tray,
  Menu,
} = require("electron");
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
  checkAction,
  dayOf,
  EventEmitter,
} = require("../../packages/core-services/index.cjs");
app.disableHardwareAcceleration();
const root = app.isPackaged
  ? path.dirname(app.getPath("exe"))
  : path.resolve(__dirname, "../..");
const smoke = process.argv.includes("--smoke");
const backgroundStart = process.argv.includes("--background");
const data = path.join(root, smoke ? "artifacts/smoke-runtime" : "runtime");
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
        "小树洞启动失败",
        "请检查软件目录是否可写，或查看 runtime 中的错误记录。原数据不会被覆盖。",
      );
      app.exit(1);
    });
}
let main,
  pet,
  store,
  host,
  background,
  quitting = false,
  queue = Promise.resolve();
const bus = new EventEmitter();
let bubble = "我在这里，安静陪着你。";
const html = (name) => path.join(__dirname, "renderer", name + ".html");
function snapshot() {
  const now = new Date();
  return {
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
    bubble,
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
  for (const w of [main, pet])
    if (w && !w.isDestroyed()) w.webContents.send("treehole:state", snapshot());
}
function create(name, options) {
  const w = new BrowserWindow({
    icon: path.join(__dirname, "assets", "treehole.ico"),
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
function submit(id, c) {
  if (!host.list().some((m) => m.id === id && m.status === "running"))
    return { allowed: false, reason: "模块未运行" };
  if (!c || typeof c !== "object" || Array.isArray(c))
    return { allowed: false, reason: "候选动作无效" };
  if (
    c.text !== undefined &&
    (typeof c.text !== "string" || c.text.length > 120)
  )
    return { allowed: false, reason: "文案过长或无效" };
  const result = checkAction(store.state, c);
  store.audit("action.checked", {
    module: id,
    action: c.action,
    allowed: result.allowed,
    reason: result.reason,
  });
  if (result.allowed && !["nothing", "idle_animation"].includes(c.action)) {
    const now = new Date();
    store.state.usage = {
      day: dayOf(now),
      count:
        (store.state.usage.day === dayOf(now) ? store.state.usage.count : 0) +
        1,
      lastAt: now.getTime(),
      ignored:
        store.state.usage.day === dayOf(now) ? store.state.usage.ignored : 0,
    };
    store.save();
    bubble = c.text || "要不要站起来活动一下？";
    publish();
  }
  return result;
}
async function start() {
  store = new Store(data);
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
  session.defaultSession.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  main = create("index", {
    show: !backgroundStart,
    width: 1180,
    height: 820,
    minWidth: 980,
    minHeight: 700,
    backgroundColor: "#f5f5ef",
    title: "小树洞 · 陪伴工作台",
  });
  const area = screen.getPrimaryDisplay().workArea;
  pet = create("pet", {
    width: 230,
    height: 270,
    x: area.x + area.width - 250,
    y: area.y + area.height - 290,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
  });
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
    icon: path.join(__dirname, "assets", "treehole.ico"),
    isQuitting: () => quitting,
    onChange: publish,
  });
  background.start();
  ipcMain.handle("treehole:command", (event, command, payload) => {
    const run = async () => {
      const sender = [main, pet].find(
        (w) => w && !w.isDestroyed() && w.webContents === event.sender,
      );
      if (
        !sender ||
        event.senderFrame !== event.sender.mainFrame ||
        !Object.values({ index: html("index"), pet: html("pet") }).some(
          (f) => pathToFileURL(f).href === event.senderFrame.url,
        )
      )
        throw Error("拒绝未经授权的请求");
      try {
        switch (command) {
          case "snapshot":
            return { ok: true, data: snapshot() };
          case "settings":
            store.updateSettings(payload);
            bus.emit("settings.changed", structuredClone(store.state.settings));
            store.audit("settings.updated");
            break;
          case "module":
            if (
              !payload ||
              typeof payload.id !== "string" ||
              typeof payload.enabled !== "boolean"
            )
              throw Error("模块参数无效");
            if (payload.enabled) await host.enable(payload.id);
            else await host.disable(payload.id);
            store.state.disabledModules = host
              .list()
              .filter((m) => m.status !== "running")
              .map((m) => m.id);
            store.save();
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
            bubble = "你好呀，今天也慢慢来。";
            break;
          case "check":
            return {
              ok: true,
              data: checkAction(store.state, {
                action: "soft_nudge",
                confidence: 1,
              }),
            };
          case "show-main":
            background.showMain();
            break;
          case "background":
            background.hideAll();
            break;
          default:
            throw Error("未知命令");
        }
        publish();
        return { ok: true, data: snapshot() };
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
    const task = queue.then(run);
    queue = task.catch(() => {});
    return task;
  });
  app.on("second-instance", () => {
    background.showMain();
  });
  if (smoke) {
    await require("../../tests/electron-smoke.cjs")({
      app,
      main,
      pet,
      root,
      background,
      host,
      backgroundStart,
    });
  }
}
app.on("before-quit", (event) => {
  if (quitting || !host) return;
  event.preventDefault();
  quitting = true;
  background?.dispose();
  host.stopAll().finally(() => app.quit());
});
app.on("window-all-closed", () => {
  if (!background?.tray) app.quit();
});
