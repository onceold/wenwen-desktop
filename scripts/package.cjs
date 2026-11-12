const path = require("node:path");
const fs = require("node:fs");
(async () => {
  const root = path.resolve(__dirname, "..");
  const tmp = path.join(root, ".cache", "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  process.env.TEMP = tmp;
  process.env.TMP = tmp;
  process.env.ELECTRON_CACHE = path.join(root, ".cache", "electron");
  const { packager } = await import("@electron/packager");
  const paths = await packager({
    dir: root,
    out: path.join(root, "dist", "v" + require("../package.json").version),
    name: "LittleTreehole",
    icon: path.join(root, "apps/desktop/assets/wenwen.ico"),
    platform: "win32",
    arch: "x64",
    overwrite: true,
    asar: false,
    electronZipDir: path.join(root, ".cache", "electron"),
    prune: true,
    ignore: [
      /^\/(?:\.git|\.cache|\.diagnostics|\.task-history|artifacts|runtime|dist|docs)(?:\/|$)/,
    ],
    win32metadata: {
      CompanyName: "Wenwen",
      FileDescription: "Wenwen Desktop Companion",
      ProductName: "Wenwen",
    },
  });
  console.log(paths.join("\n"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
