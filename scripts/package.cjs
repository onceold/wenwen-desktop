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
      /^\/(?:services|\.env(?:\..*)?|quota\.sqlite(?:-.*)?)(?:\/|$)/,
      /^\/(?:\.git|\.cache|\.diagnostics|\.task-history|artifacts|art|runtime|dist|docs)(?:\/|$)/,
    ],
    win32metadata: {
      CompanyName: "Wenwen",
      FileDescription: "Wenwen Desktop Companion",
      ProductName: "Wenwen",
    },
  });
  console.log(paths.join("\n"));
  const model = require("../packages/modules/voice/model-path.cjs").modelDir();
  for (const output of paths) {
    for (const [source, name] of [
      ["动作试映.html", "动作试映.html"],
      ["便携版使用说明.txt", "使用说明.txt"],
    ]) {
      fs.copyFileSync(path.join(root, "docs", source), path.join(output, name));
    }
    if (process.env.WENWEN_SERVICE_URL) {
      const { baseUrl } =
        require("../packages/core-services/conversation.cjs").validateConfig({
          baseUrl: process.env.WENWEN_SERVICE_URL,
          model: "wenwen",
          apiKey: "",
        });
      fs.writeFileSync(
        path.join(output, "resources/app/apps/desktop/service.json"),
        JSON.stringify({ baseUrl }),
      );
    }
    const dest = path.join(
      output,
      "resources/app/packages/modules/voice/model",
    );
    fs.mkdirSync(dest, { recursive: true });
    for (const file of ["model.int8.onnx", "tokens.txt", "README.md"])
      fs.copyFileSync(path.join(model, file), path.join(dest, file));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
