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

function createVoiceHost() {
  const file = path.join(__dirname, "renderer", "voice.html");
  const url = pathToFileURL(file).href;
  const isolated = session.fromPartition("voice-capture", { cache: false });
  let view, lease;
  let job,
    previewReady = false;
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
    previewReady = false;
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
    if (action === "transcribe" && lease.used && lease.active && !job) {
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
        previewReady = !!text;
        return { text };
      } catch (error) {
        return { error: error.message };
      }
    }
    if (
      action === "draft" &&
      previewReady &&
      typeof ticket === "string" &&
      ticket.trim() &&
      ticket.length <= 2000
    ) {
      view.getParentWindow().webContents.send("voice:draft", ticket.trim());
      close();
      return true;
    }
    if (action === "close") close();
    return false;
  });
  function open(parent) {
    if (!parent.isVisible() || parent.isMinimized()) return;
    if (view) {
      view.focus();
      return;
    }
    const child = new BrowserWindow({
      parent,
      modal: true,
      alwaysOnTop: true,
      width: 390,
      height: 440,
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
      if (view === child && parent.isVisible() && !parent.isMinimized())
        child.show();
      else if (view === child) close();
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
  return { open, close };
}
module.exports = { createVoiceHost };
