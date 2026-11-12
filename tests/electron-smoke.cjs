const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
module.exports = async ({ app, main, pet, root }) => {
  const out = path.join(root, "artifacts");
  fs.mkdirSync(out, { recursive: true });
  const errors = [];
  main.webContents.on("console-message", (event) => {
    if (event.level === "error") errors.push(event.message);
  });
  try {
    for (const w of [main, pet])
      if (w.webContents.isLoading())
        await new Promise((resolve) =>
          w.webContents.once("did-finish-load", resolve),
        );
    const run = (code) => main.webContents.executeJavaScript(code);
    const result = await run(`(async()=>{
   const call=async(n,p)=>{const r=await window.treehole.command(n,p);if(!r.ok)throw Error(r.error.message);return r.data;};
   const initial=await call('snapshot');
   await call('settings',{dailyLimit:3});
   const saved=await call('snapshot');
   const invalid=await window.treehole.command('settings',{dailyLimit:99});
   await call('module',{id:'example',enabled:false});const off=await call('snapshot');
   await call('module',{id:'example',enabled:true});
   await call('preview');
   const final=await call('snapshot');
   await call('settings',{dailyLimit:4});
   document.querySelector('[data-view="settings"]').click();
   return {initial,saved,invalid,off,final,visible:!document.querySelector('#settings').hidden,nodeUnavailable:typeof require==='undefined'};
  })()`);
    assert.equal(result.saved.settings.dailyLimit, 3);
    assert.equal(result.invalid.ok, false);
    assert.equal(
      result.off.modules.find((m) => m.id === "example").status,
      "stopped",
    );
    assert.equal(
      result.final.modules.find((m) => m.id === "example").status,
      "running",
    );
    assert.equal(result.visible, true);
    assert.equal(result.nodeUnavailable, true);
    console.log("IPC and UI checks passed");
    main.restore();
    main.show();
    main.focus();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    fs.writeFileSync(
      path.join(out, "settings.png"),
      (await main.webContents.capturePage()).toPNG(),
    );
    await run(`document.querySelector('[data-view="home"]').click()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    fs.writeFileSync(
      path.join(out, "prototype.png"),
      (await main.webContents.capturePage()).toPNG(),
    );
    fs.writeFileSync(
      path.join(out, "pet.png"),
      (await pet.webContents.capturePage()).toPNG(),
    );
    assert.equal(errors.length, 0, errors.join("\n"));
    fs.writeFileSync(
      path.join(out, "smoke-result.json"),
      JSON.stringify(
        {
          passed: true,
          checks: [
            "IPC 白名单",
            "真实设置保存",
            "非法设置拦截",
            "模块停用和重启",
            "界面导航",
            "渲染进程禁用 Node",
            "双窗口截图",
          ],
          ...result,
        },
        null,
        2,
      ),
    );
    console.log("Electron smoke passed");
    app.quit();
  } catch (e) {
    fs.writeFileSync(path.join(out, "smoke-error.txt"), String(e.stack));
    console.error(e);
    app.exit(1);
  }
};
