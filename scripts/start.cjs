const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
const tmp = path.join(root, ".cache", "tmp");
fs.mkdirSync(tmp, { recursive: true });
const env = { ...process.env, TEMP: tmp, TMP: tmp };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(require("electron"), [root, ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
  cwd: root,
});
child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (e) => {
  console.error(e);
  process.exit(1);
});
