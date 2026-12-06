const fs = require("node:fs");
const path = require("node:path");
const { app, dialog } = require("electron");
const { installedProfile, migrateProfile } = require("./profile.cjs");
const profile = installedProfile(app);

if (!profile || fs.existsSync(profile) || process.argv.includes("--smoke")) {
  require("./main.cjs");
} else {
  // Keep Chromium startup files separate until the selected profile is complete.
  const setupDir = path.join(path.dirname(profile), "setup");
  fs.mkdirSync(setupDir, { recursive: true });
  app.setPath("userData", setupDir);
  app.setAppLogsPath(path.join(setupDir, "logs"));
  if (!app.requestSingleInstanceLock()) app.quit();
  else
    app
      .whenReady()
      .then(async () => {
        const choice = await dialog.showMessageBox({
          type: "question",
          title: "首次启动问问",
          message: "如何开始使用问问？",
          detail:
            "如果使用过便携版，请先从托盘退出旧版，再选择旧版的 runtime 文件夹。旧版资料将保留。",
          buttons: ["使用旧版资料", "全新开始", "退出"],
          cancelId: 2,
          defaultId: 0,
        });
        if (choice.response === 2) return;
        if (choice.response === 0) {
          const selection = await dialog.showOpenDialog({
            title: "选择旧版 runtime",
            properties: ["openDirectory"],
          });
          if (selection.canceled) return;
          migrateProfile(selection.filePaths[0], profile);
        } else fs.mkdirSync(profile);
        app.relaunch();
      })
      .catch((err) => dialog.showErrorBox("问问初始化失败", err.message))
      .finally(() => app.quit());
}
