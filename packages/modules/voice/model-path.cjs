const path = require("node:path");
const fs = require("node:fs");
const name = "sherpa-onnx-paraformer-zh-small-2024-03-09";
function modelDir() {
  const bundled = path.join(__dirname, "model");
  return fs.existsSync(bundled)
    ? bundled
    : path.resolve(__dirname, "../../../.cache", name);
}
module.exports = { modelDir };
