const { shell, session } = require("electron");
const {
  createZhihuSearch,
} = require("../../packages/core-services/zhihu-search.cjs");

function createZhihuCheck(main) {
  const search = createZhihuSearch({
    fetch: (url, options) =>
      session.fromPartition("wenwen-zhihu").fetch(url.href, options),
  });
  let pending;
  let results = [];
  function stop() {
    pending?.abort();
    results = [];
  }
  main.on("hide", stop);
  main.on("minimize", stop);
  main.on("closed", stop);
  main.webContents.on("did-start-navigation", stop);
  main.webContents.on("render-process-gone", stop);
  return async (command, payload, sender) => {
    if (sender !== main) throw Error("请在工作台测试知乎连接");
    if (command === "zhihu-stop") {
      stop();
      return;
    }
    if (!main.isVisible() || main.isMinimized()) throw Error("请先打开工作台");
    if (command === "zhihu-open") {
      if (!Number.isInteger(payload) || !results[payload])
        throw Error("来源已失效，请重新检索");
      await shell.openExternal(results[payload].url);
      return;
    }
    if (pending) throw Error("已有知乎检索正在进行");
    results = [];
    const controller = new AbortController();
    pending = controller;
    try {
      const rows = await search({
        topic: "阳台薄荷怎么养",
        limit: 3,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      results = rows;
      return rows;
    } finally {
      pending = undefined;
    }
  };
}
module.exports = { createZhihuCheck };
