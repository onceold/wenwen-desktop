const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "treehole",
  Object.freeze({
    command: (name, payload) =>
      ipcRenderer.invoke("treehole:command", name, payload),
    subscribe: (listener) => {
      const handler = (_event, state) => listener(state);
      ipcRenderer.on("treehole:state", handler);
      return () => ipcRenderer.removeListener("treehole:state", handler);
    },
  }),
);
