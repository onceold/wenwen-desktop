const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { BackgroundRuntime } = require("../apps/desktop/background.cjs");
test("主体后台隐藏、托盘恢复、关闭保活与显式退出清理", async () => {
  const win = () =>
    Object.assign(new EventEmitter(), {
      visible: true,
      isDestroyed: () => false,
      hide() {
        this.visible = false;
      },
      show() {
        this.visible = true;
      },
      restore() {},
      focus() {},
      showInactive() {
        this.visible = true;
      },
    });
  const main = win(),
    pet = win();
  let menu,
    quits = 0;
  class Tray extends EventEmitter {
    setToolTip() {}
    setContextMenu(m) {
      menu = m;
    }
    destroy() {
      this.dead = true;
    }
  }
  const runtime = new BackgroundRuntime({
    Tray,
    Menu: { buildFromTemplate: (x) => x },
    app: {
      quit() {
        quits++;
      },
    },
    main,
    pet,
    icon: "icon",
    isQuitting: () => false,
  });
  runtime.start();
  let prevented = false;
  main.emit("close", {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(main.visible, false);
  assert.equal(quits, 0);
  runtime.hideAll();
  assert.equal(pet.visible, false);
  runtime.tray.emit("double-click");
  assert.equal(main.visible, true);
  menu.find((x) => x.id === "show-pet").click();
  assert.equal(pet.visible, true);
  menu.find((x) => x.id === "quit").click();
  assert.equal(quits, 1);
  runtime.dispose();
  assert.equal(runtime.tray, null);
  main.emit("close", {
    preventDefault() {
      throw Error("handler leaked");
    },
  });
});
