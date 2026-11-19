const { fork } = require("node:child_process");
const path = require("node:path");
function transcribe(samples, signal) {
  if (
    !(samples instanceof Int16Array) ||
    !samples.length ||
    samples.length > 960000
  )
    throw Error("录音数据无效");
  if (signal?.aborted) return Promise.reject(Error("转写已取消"));
  if (!samples.some((value) => value !== 0)) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    const child = fork(path.join(__dirname, "decode.cjs"), [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      silent: true,
      serialization: "advanced",
      windowsHide: true,
      execArgv: [],
    });
    const fail = () =>
      reject(Error("中文离线转写失败，请检查模型安装或重新录音"));
    const stop = () => {
      child.kill();
      fail();
    };
    const timer = setTimeout(stop, 60000);
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", fail);
    child.once("message", (result) => {
      if (!signal?.aborted && typeof result?.text === "string")
        resolve(result.text.trim().slice(0, 2000));
      else fail();
    });
    child.once("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      fail();
    });
    child.send({ samples }, (error) => {
      if (error) stop();
    });
  });
}
module.exports = { transcribe };
