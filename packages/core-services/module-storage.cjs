const fs = require("node:fs");
const path = require("node:path");
// 每个模块单独文件；只接收 JSON，不接受调用方提供路径。
function moduleStorage(root, id) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw Error("模块 ID 无效");
  const dir = path.join(root, "modules");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, id + ".json");
  const keyCheck = (key) => {
    if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(key))
      throw Error("存储键无效");
  };
  const read = () => {
    if (!fs.existsSync(file)) return {};
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error("模块存储损坏");
    return value;
  };
  const write = (value) => {
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json) > 256 * 1024)
      throw Error("模块存储超出 256 KiB");
    fs.writeFileSync(file + ".tmp", json);
    fs.renameSync(file + ".tmp", file);
  };
  return Object.freeze({
    get(key) {
      keyCheck(key);
      const data = read();
      return Object.hasOwn(data, key) ? structuredClone(data[key]) : undefined;
    },
    set(key, value) {
      keyCheck(key);
      const json = JSON.stringify(value, (_, v) => {
        if (
          v === undefined ||
          typeof v === "function" ||
          typeof v === "symbol" ||
          (typeof v === "number" && !Number.isFinite(v))
        )
          throw Error("存储仅支持 JSON 值");
        return v;
      });
      const data = read();
      Object.defineProperty(data, key, {
        value: JSON.parse(json),
        enumerable: true,
        configurable: true,
        writable: true,
      });
      write(data);
    },
    delete(key) {
      keyCheck(key);
      const data = read();
      delete data[key];
      write(data);
    },
  });
}
module.exports = { moduleStorage };
