const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { Store } = require("../../packages/core-services/index.cjs");

function installedProfile(app) {
  if (
    !app.isPackaged ||
    !fs.existsSync(path.join(process.resourcesPath, "installed.flag"))
  )
    return null;
  const local = process.env.LOCALAPPDATA;
  if (!local || !path.isAbsolute(local))
    throw Error("无法定位 Windows 本地用户目录");
  return path.join(local, "Wenwen", "runtime");
}

function inventory(source) {
  if (!fs.lstatSync(source).isDirectory())
    throw Error("请选择旧版 runtime 文件夹");
  const files = [];
  function list(dir, names) {
    const folder = path.join(source, dir);
    if (!fs.existsSync(folder)) return;
    if (!fs.lstatSync(folder).isDirectory())
      throw Error("资料目录包含链接或无效文件夹");
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!names(entry.name)) continue;
      if (!entry.isFile()) throw Error("资料中包含链接或无效文件");
      files.push(path.join(dir, entry.name));
    }
  }
  list("", (name) =>
    ["state.json", "install-id", "model.json", "Local State"].includes(name),
  );
  list("session", (name) => name === "Local State");
  list("modules", (name) => /^[a-z0-9-]+\.json$/.test(name));
  list("memory", (name) =>
    ["memory.sqlite", "memory.sqlite-wal", "memory.sqlite-journal"].includes(
      name,
    ),
  );
  if (
    !files.some((name) =>
      [
        "state.json",
        "install-id",
        path.join("memory", "memory.sqlite"),
      ].includes(name),
    )
  )
    throw Error("此目录没有问问的旧版资料");
  return files.sort();
}

function migrateProfile(source, destination) {
  if (fs.existsSync(destination)) throw Error("安装版已有资料，已停止迁移");
  const files = inventory(source);
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const stage = fs.mkdtempSync(path.join(parent, ".wenwen-import-"));
  const digest = (file) =>
    createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  try {
    for (const name of files) {
      const target = path.join(stage, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(
        path.join(source, name),
        target,
        fs.constants.COPYFILE_EXCL,
      );
    }
    if (
      JSON.stringify(files) !== JSON.stringify(inventory(source)) ||
      files.some(
        (name) =>
          digest(path.join(source, name)) !== digest(path.join(stage, name)),
      )
    )
      throw Error("旧资料仍在变化，请从托盘退出旧版后重试");
    new Store(stage);
    for (const name of files.filter(
      (name) => name.endsWith(".json") || path.basename(name) === "Local State",
    )) {
      JSON.parse(fs.readFileSync(path.join(stage, name), "utf8"));
    }
    if (fs.existsSync(path.join(stage, "memory", "memory.sqlite"))) {
      const {
        MemoryStore,
      } = require("../../packages/core-services/memory.cjs");
      const memory = new MemoryStore(path.join(stage, "memory"));
      try {
        memory.list();
      } finally {
        memory.db.close();
      }
    }
    if (fs.existsSync(destination)) throw Error("安装版已有资料，已停止迁移");
    fs.renameSync(stage, destination);
  } finally {
    if (fs.existsSync(stage) && path.dirname(stage) === parent)
      fs.rmSync(stage, { recursive: true });
  }
}
module.exports = { installedProfile, migrateProfile };
