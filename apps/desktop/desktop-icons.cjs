const { execFile } = require("node:child_process");
const path = require("node:path");
function readDesktopIcons() {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(__dirname, "desktop-icons.ps1"),
      ],
      {
        windowsHide: true,
        timeout: 8000,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
      },
      (error, output) => {
        if (error)
          return reject(
            Error("无法读取 Windows 桌面图标，请确认资源管理器正在运行"),
          );
        try {
          resolve(JSON.parse(output.replace(/^\uFEFF/, "")));
        } catch {
          reject(Error("桌面图标数据无效"));
        }
      },
    );
  });
}
module.exports = { readDesktopIcons };
