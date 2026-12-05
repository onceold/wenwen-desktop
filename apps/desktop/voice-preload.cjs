const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("voice", {
  prepare: () => ipcRenderer.invoke("voice:action", "prepare"),
  confirm: (ticket) => ipcRenderer.invoke("voice:action", "confirm", ticket),
  close: () => ipcRenderer.invoke("voice:action", "close"),
  transcribe: (pcm) => ipcRenderer.invoke("voice:action", "transcribe", pcm),
  onOutside: (fn) => {
    ipcRenderer.on("voice:outside", (_, value) => fn(value));
  },
  onStart: (listener) => ipcRenderer.once("voice:start", () => listener()),
  onRelease: (listener) => ipcRenderer.once("voice:release", () => listener()),
});
