const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("voice", {
  prepare: () => ipcRenderer.invoke("voice:action", "prepare"),
  confirm: (ticket) => ipcRenderer.invoke("voice:action", "confirm", ticket),
  close: () => ipcRenderer.invoke("voice:action", "close"),
  transcribe: (pcm) => ipcRenderer.invoke("voice:action", "transcribe", pcm),
  draft: (text) => ipcRenderer.invoke("voice:action", "draft", text),
});
