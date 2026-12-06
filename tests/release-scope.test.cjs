const { test } = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../packages/modules/registry.cjs");
const { ModuleHost } = require("../packages/core-services/index.cjs");

test("发布清单锁定四个内置模块的版本、权限和依赖", () => {
  const host = new ModuleHost(() => ({}));
  for (const mod of registry) host.register(mod);
  assert.deepEqual(host.validate(), [
    "pet-presence",
    "example",
    "autonomy",
    "chat-invitation",
  ]);
  assert.deepEqual(
    registry.map(({ id, version, apiVersion, permissions, requires = [] }) => [
      id,
      version,
      apiVersion,
      permissions,
      requires,
    ]),
    [
      ["pet-presence", "0.4.0", 1, ["events.subscribe"], []],
      ["example", "0.1.0", 1, ["events.subscribe", "storage"], []],
      ["autonomy", "0.6.0", 1, [], []],
      ["chat-invitation", "1.0.0", 1, [], []],
    ],
  );
  assert.deepEqual(host.evaluate("unknown", {}), {
    action: "nothing",
    confidence: 1,
  });
});
