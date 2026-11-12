const fs = require("node:fs");
const path = require("node:path");
const id = process.argv[2];
if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
  console.error(
    "用法: npm run module:create -- my-module（小写字母、数字、连字符）",
  );
  process.exit(1);
}
const dir = path.join(__dirname, "../packages/modules", id);
fs.mkdirSync(dir); // 已有目录直接失败，绝不覆盖。
fs.writeFileSync(
  path.join(dir, "index.cjs"),
  `// @ts-check
/** @type {import('../../contracts').TreeholeModule} */
module.exports = {
  id: '${id}',
  name: '${id}',
  description: '请填写模块职责',
  version: '0.1.0',
  apiVersion: 1,
  permissions: [],
  requires: [],
  capabilities: [],
  start(ctx) {
    ctx.logger.info('started');
    // 将 ctx.signal 传给支持取消的异步任务；清理定时器、请求及设备。
    return () => ctx.logger.info('stopped');
  },
};
`,
);
console.log(
  `已创建 ${id}。审核后手动加入 packages/modules/registry.cjs；参见 docs/模块接入指南.md。`,
);
