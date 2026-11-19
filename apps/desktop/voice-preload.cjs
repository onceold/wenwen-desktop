const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("voice", {
  prepare: () => ipcRenderer.invoke("voice:action", "prepare"),
  confirm: (ticket) => ipcRenderer.invoke("voice:action", "confirm", ticket),
  close: () => ipcRenderer.invoke("voice:action", "close"),
});
