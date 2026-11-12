const { ModuleHost } = require("../packages/core-services/index.cjs");
const host = new ModuleHost(() => ({}));
for (const module of require("../packages/modules/registry.cjs"))
  host.register(module);
console.log("模块清单及依赖通过，启动顺序: " + host.validate().join(" → "));
