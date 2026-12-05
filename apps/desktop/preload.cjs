const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "treehole",
  Object.freeze({
    onModelSettings: (fn) => {
      ipcRenderer.on("treehole:model-settings", () => fn());
    },
    onReduce: (fn) => {
      ipcRenderer.on("treehole:reduce", (_, flag) => fn(flag));
    },
    onRepeat: (fn) => {
      ipcRenderer.on("treehole:repeat", (_, mode) => fn(mode));
    },
    command: (name, payload) =>
      ipcRenderer.invoke("treehole:command", name, payload),
    subscribe: (listener) => {
      const handler = (_event, state) => listener(state);
      ipcRenderer.on("treehole:state", handler);
      return () => ipcRenderer.removeListener("treehole:state", handler);
    },
  }),
);
