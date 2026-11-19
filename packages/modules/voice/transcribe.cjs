const { spawn } = require("node:child_process");
const path = require("node:path");
function transcribe(samples, signal) {
  if (
    !(samples instanceof Int16Array) ||
    !samples.length ||
    samples.length > 960000
  )
    throw Error("录音数据无效");
  return new Promise((resolve, reject) => {
    const program = require("node:fs").readFileSync(
      path.join(__dirname, "recognize.ps1"),
      "utf8",
    );
    const child = spawn(
      path.join(
        process.env.SystemRoot,
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(program, "utf16le").toString("base64"),
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal },
    );
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => child.kill(), 35000);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > 16000) child.kill();
      else chunks.push(chunk);
    });
    child.on("error", () => reject(Error("本地识别不可用")));
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 || size > 16000)
        reject(
          Error(
            code === 2
              ? "请安装 Windows 简体中文语音识别组件"
              : "本地识别未完成",
          ),
        );
      else
        resolve(Buffer.concat(chunks).toString("utf8").trim().slice(0, 2000));
    });
    child.stdin.end(
      Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength),
    );
  });
}
module.exports = { transcribe };
