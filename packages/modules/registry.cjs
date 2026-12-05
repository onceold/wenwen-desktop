// 仅加载审核过且随应用发布的模块，不从任意目录执行代码。
module.exports = [
  require("./pet-presence/index.cjs"),
  require("./example/index.cjs"),
  require("./autonomy/index.cjs"),
  require("./chat-invitation/index.cjs"),
];
