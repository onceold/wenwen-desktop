const fs = require("node:fs");
const path = require("node:path");
const { validateConfig } = require("./conversation.cjs");
class ModelSettings {
  constructor(dir, crypto) {
    this.file = path.join(dir, "model.json");
    this.crypto = crypto;
    this.value = { baseUrl: "", model: "", encryptedKey: "" };
    if (fs.existsSync(this.file))
      this.value = JSON.parse(fs.readFileSync(this.file, "utf8"));
  }
  public() {
    return {
      baseUrl: this.value.baseUrl,
      model: this.value.model,
      hasKey: !!this.value.encryptedKey,
    };
  }
  get() {
    return {
      ...this.public(),
      apiKey: this.value.encryptedKey
        ? this.crypto.decryptString(
            Buffer.from(this.value.encryptedKey, "base64"),
          )
        : "",
    };
  }
  save(input) {
    const c = validateConfig(input);
    if (c.apiKey && !this.crypto.isEncryptionAvailable())
      throw Error("系统密钥加密不可用");
    const next = {
      baseUrl: c.baseUrl,
      model: c.model,
      encryptedKey: c.apiKey
        ? this.crypto.encryptString(c.apiKey).toString("base64")
        : "",
    };
    fs.writeFileSync(this.file + ".tmp", JSON.stringify(next));
    fs.renameSync(this.file + ".tmp", this.file);
    this.value = next;
  }
}
module.exports = { ModelSettings };
