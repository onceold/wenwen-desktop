// 主体基础设施：模块生命周期不随窗口显隐而变化。
class BackgroundRuntime {
  constructor({
    app,
    Tray,
    Menu,
    main,
    pet,
    icon,
    isQuitting,
    onChange = () => {},
    onBackground = () => {},
  }) {
    Object.assign(this, {
      app,
      Tray,
      Menu,
      main,
      pet,
      icon,
      isQuitting,
      onChange,
      onBackground,
    });
    this.tray = null;
    this.closeHandler = (event) => {
      if (!this.isQuitting() && this.tray) {
        event.preventDefault();
        this.main.hide();
        this.onChange();
      }
    };
  }
  start() {
    this.tray = new this.Tray(this.icon);
    this.tray.setToolTip("问问 · 后台陪伴中");
    this.menu = this.Menu.buildFromTemplate([
      { id: "show-main", label: "打开工作台", click: () => this.showMain() },
      {
        id: "show-pet",
        label: "显示桌宠",
        click: () => {
          if (!this.pet.isDestroyed()) this.pet.showInactive();
          this.onChange();
        },
      },
      {
        id: "hide-pet",
        label: "隐藏桌宠",
        click: () => {
          if (!this.pet.isDestroyed()) this.pet.hide();
          this.onChange();
        },
      },
      {
        id: "background",
        label: "转入后台（隐藏全部窗口）",
        click: () => this.hideAll(),
      },
      { type: "separator" },
      { id: "quit", label: "退出问问", click: () => this.app.quit() },
    ]);
    const update = () => {
      if (!this.tray || !this.pet.isVisible || !this.menu.getMenuItemById)
        return;
      this.menu.getMenuItemById("show-pet").visible = !this.pet.isVisible();
      this.menu.getMenuItemById("hide-pet").visible = this.pet.isVisible();
      this.tray.setContextMenu(this.menu);
    };
    this.pet.on?.("show", update);
    this.pet.on?.("hide", update);
    this.tray.setContextMenu(this.menu);
    update();
    this.tray.on("double-click", () => this.showMain());
    this.main.on("close", this.closeHandler);
  }
  showMain() {
    if (this.main.isDestroyed()) return;
    this.main.restore();
    this.main.show();
    this.main.focus();
    this.onChange();
  }
  hideAll() {
    this.onBackground();
    if (!this.main.isDestroyed()) this.main.hide();
    if (!this.pet.isDestroyed()) this.pet.hide();
    this.onChange();
  }
  dispose() {
    this.main.removeListener("close", this.closeHandler);
    this.tray?.destroy();
    this.tray = null;
  }
}
module.exports = { BackgroundRuntime };
