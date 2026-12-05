const {
  BrowserWindow,
  ipcMain,
  session,
  systemPreferences,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  CaptureLease,
} = require("../../packages/modules/voice/capture-lease.cjs");

function createVoiceHost(send) {
  const file = path.join(__dirname, "renderer", "voice.html");
  const url = pathToFileURL(file).href;
  const isolated = session.fromPartition("voice-capture", { cache: false });
  let view, lease;
  let job,
    released = false;
  const visible = () =>
    !!view && !view.isDestroyed() && view.isVisible() && !view.isMinimized();
  const owns = (contents) =>
    visible() && view.webContents === contents && contents.getURL() === url;
  isolated.setPermissionCheckHandler(
    (contents, permission, origin, details) =>
      owns(contents) &&
      permission === "media" &&
      details.isMainFrame === true &&
      details.requestingUrl === url &&
      lease.check(details.mediaType),
  );
  isolated.setPermissionRequestHandler((contents, permission, reply, details) =>
    reply(
      owns(contents) &&
        permission === "media" &&
        details.isMainFrame &&
        details.requestingUrl === url &&
        lease.request(details.mediaTypes),
    ),
  );
  function close() {
    const closing = view;
    view = null;
    job?.abort();
    job = null;
    released = false;
    lease?.close();
    lease = null;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }
  ipcMain.handle("voice:action", async (event, action, ticket) => {
    if (
      !owns(event.sender) ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== url
    )
      return false;
    if (action === "prepare") return lease.prepare();
    if (action === "confirm") return lease.confirm(ticket);
    if (
      action === "transcribe" &&
      released &&
      lease.used &&
      lease.active &&
      !job
    ) {
      lease.close();
      const current = new AbortController();
      job = current;
      try {
        const text =
          await require("../../packages/modules/voice/transcribe.cjs").transcribe(
            ticket,
            current.signal,
          );
        if (job !== current) return false;
        if (!text) return { error: "未识别到语音，未发送。" };
        send(text);
        close();
        return { sent: true };
      } catch (error) {
        return { error: error.message };
      }
    }
    if (action === "close") close();
    return false;
  });
  let outside = false;
  function open(parent) {
    if (!parent.isVisible() || parent.isMinimized()) return;
    if (view) close();
    outside = false;
    const bounds = parent.getBounds();
    const area = require("electron").screen.getDisplayMatching(bounds).workArea;
    const child = new BrowserWindow({
      parent,
      frame: false,
      focusable: true,
      ...require("./placement.cjs").beside(bounds, area, 288, 196, 0),
      alwaysOnTop: true,
      resizable: false,
      show: false,
      title: "限时录音",
      webPreferences: {
        session: isolated,
        preload: path.join(__dirname, "voice-preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
      },
    });
    view = child;
    lease = new CaptureLease({
      visible,
      expire: close,
      permission: async () =>
        !["denied", "restricted"].includes(
          systemPreferences.getMediaAccessStatus("microphone"),
        ),
    });
    child.setMenu(null);
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    child.webContents.on("will-navigate", (event) => event.preventDefault());
    child.webContents.on("render-process-gone", close);
    child.once("ready-to-show", () => {
      if (view === child && parent.isVisible() && !parent.isMinimized()) {
        child.showInactive();
        child.webContents.send("voice:outside", outside);
        child.webContents.send("voice:start");
      } else if (view === child) close();
    });
    for (const event of ["hide", "minimize", "closed"])
      parent.once(event, close);
    child.once("closed", () => {
      for (const event of ["hide", "minimize", "closed"])
        parent.off(event, close);
      if (view === child) close();
    });
    child.on("minimize", close);
    child.on("hide", close);
    child.loadFile(file).catch(() => {
      if (view === child) close();
    });
  }
  function release() {
    if (!view || released) return;
    released = true;
    if (!visible() || !lease.used) close();
    else view.webContents.send("voice:release");
  }
  return {
    open,
    close,
    release,
    outside(value) {
      outside = value;
      view?.webContents.send("voice:outside", value);
    },
    isOpen: () => !!view,
  };
}
module.exports = { createVoiceHost };
