const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
module.exports = async ({
  app,
  main,
  pet,
  artifacts: out,
  background,
  host,
  backgroundStart,
}) => {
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
    const {
      movePetWindow,
    } = require("../packages/core-services/pet-travel.cjs");
    if (backgroundStart) {
      assert.equal(main.isVisible(), false);
      assert.equal(pet.isVisible(), false);
      background.menu.getMenuItemById("show-pet").click();
      assert.equal(pet.isVisible(), true);
    }
    await pet.webContents.executeJavaScript(
      "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    );
    const originalBounds = pet.getBounds();
    // Exercise the preview through the real IPC and action button in the
    // packaged desktop, including the handoff back to the native sprite.
    const transition = await pet.webContents.executeJavaScript(`(async () => {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      for (let i=0; i<100 && !document.body.classList.contains("motion-enabled"); i++) await wait(30);
      const surface = document.querySelector(".motion-surface");
      const ready = document.body.classList.contains("motion-enabled");
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("reduced-motion");
      await window.treehole.command("pet-mode","idle");
      await wait(600);
      document.querySelector('[data-pet-action="crawl"]').click();
      let observed = false;
      for (let i=0;i<60;i++) {
        if(document.body.dataset.mode==="crawl" && (still || !surface.hidden)) { observed=true;break; }
        await wait(12);
      }
      await wait(600);
      const settled = surface.hidden && document.body.dataset.mode==="crawl";
      await window.treehole.command("pet-mode","auto");
      return {ready,observed,settled};
    })()`);
    assert.deepEqual(transition, {
      ready: true,
      observed: true,
      settled: true,
    });
    await require("./expression-smoke.cjs")(main, pet);
    for (let i = 0; i < 1000; i++) {
      movePetWindow(pet, originalBounds.x + (i % 2), originalBounds.y);
      const bounds = pet.getBounds();
      assert.ok(
        Math.abs(bounds.width - 230) <= 2,
        "Repeated moves must preserve pet width",
      );
      assert.ok(
        Math.abs(bounds.height - 270) <= 2,
        "Repeated moves must preserve pet height",
      );
    }
    movePetWindow(pet, originalBounds.x, originalBounds.y);
    const transparent = await pet.webContents.executeJavaScript(`({
      root:getComputedStyle(document.documentElement).backgroundColor,
      body:getComputedStyle(document.body).backgroundColor
    })`);
    assert.equal(transparent.root, "rgba(0, 0, 0, 0)");
    assert.equal(transparent.body, "rgba(0, 0, 0, 0)");
    const petImage = await pet.webContents.capturePage();
    const pixels = petImage.toBitmap();
    assert.equal(pixels[3], 0, "桌宠窗口左上角必须完全透明");
    assert.equal(pixels[pixels.length - 1], 0, "桌宠窗口右下角必须完全透明");
    const run = (code) => main.webContents.executeJavaScript(code);
    const popup = async () => {
      await pet.webContents.executeJavaScript(
        "window.treehole.command('tools','menu')",
      );
      for (let i = 0; i < 100; i++) {
        const w = require("electron")
          .BrowserWindow.getAllWindows()
          .find(
            (w) =>
              w.getTitle() === "问问菜单" &&
              w.isVisible() &&
              !w.webContents.isLoading(),
          );
        if (w) return w;
        await new Promise((r) => setTimeout(r, 40));
      }
      throw Error("菜单未显示");
    };
    const tools = await popup();
    const toolJs = (code) => tools.webContents.executeJavaScript(code);
    const capture = async (w, id) => {
      await new Promise((r) => setTimeout(r, 140));
      fs.writeFileSync(
        path.join(out, id + ".png"),
        (await w.webContents.capturePage()).toPNG(),
      );
    };
    await capture(tools, "menu");
    assert.equal((await toolJs("treehole.command('memory-list')")).ok, false);
    await toolJs("document.querySelector('#chat-open').click()");
    await new Promise((r) => setTimeout(r, 220));
    const chatWindow = require("electron")
      .BrowserWindow.getAllWindows()
      .find((w) => w.getTitle() === "和问问聊聊");
    assert.ok(chatWindow, "pet opens chat window");
    if (chatWindow.webContents.isLoading())
      await new Promise((r) =>
        chatWindow.webContents.once("did-finish-load", r),
      );
    assert.equal(
      await chatWindow.webContents.executeJavaScript(
        `!!document.querySelector('#input')`,
      ),
      true,
    );
    const chatInvalid = await chatWindow.webContents.executeJavaScript(
      `window.treehole.command('chat-send','')`,
    );
    assert.equal(chatInvalid.ok, false);
    assert.equal(
      (
        await chatWindow.webContents.executeJavaScript(
          `window.treehole.command('snapshot')`,
        )
      ).ok,
      true,
    );
    await run(`window.treehole.command('chat-open')`);
    assert.equal(
      require("electron")
        .BrowserWindow.getAllWindows()
        .filter((w) => w.getTitle() === "和问问聊聊").length,
      1,
    );
    await chatWindow.webContents
      .capturePage()
      .then((image) =>
        fs.writeFileSync(path.join(out, "chat.png"), image.toPNG()),
      );
    assert.equal(
      (await run("window.treehole.command('voice-open')")).ok,
      false,
    );
    pet.showInactive();
    await popup();
    const openedVoice = await toolJs("window.treehole.command('voice-open')");
    assert.ok(openedVoice.ok);
    const voice = require("electron")
      .BrowserWindow.getAllWindows()
      .find((window) => window.getParentWindow() === tools);
    assert.ok(voice);
    if (!voice.isVisible())
      await new Promise((resolve) => voice.once("show", resolve));
    const inVoice = (code) => voice.webContents.executeJavaScript(code);
    assert.equal(await inVoice("typeof window.treehole"), "undefined");
    let voiceState;
    for (let attempt = 0; attempt < 80; attempt++) {
      voiceState = await inVoice(
        "document.querySelector('#state').textContent",
      );
      if (voiceState.includes("正在录音")) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.match(voiceState, /正在录音/);
    await capture(voice, "voice");
    assert.ok((await toolJs("treehole.command('voice-outside',true)")).ok);
    await new Promise((r) => setTimeout(r, 350));
    assert.match(
      await inVoice("document.querySelector('#state').textContent"),
      /取消/,
    );
    await toolJs("treehole.command('voice-outside',false)");
    if (process.argv.includes("--voice-timeout-smoke")) {
      await new Promise((resolve, reject) => {
        const limit = setTimeout(() => reject(Error("录音超时未停止")), 62000);
        voice.once("closed", () => {
          clearTimeout(limit);
          resolve();
        });
      });
    } else if (backgroundStart) {
      const shut = new Promise((resolve) => voice.once("closed", resolve));
      await toolJs("window.treehole.command('voice-cancel')");
      await shut;
    } else {
      await toolJs("window.treehole.command('voice-release')");
      let result;
      for (let attempt = 0; attempt < 150; attempt++) {
        result = await inVoice("document.querySelector('#state').textContent");
        if (/未识别到语音|测试录音已转写，未发送/.test(result)) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.match(result, /未识别到语音|测试录音已转写，未发送/);
      const closed = new Promise((resolve) => voice.once("closed", resolve));
      const point = await inVoice(
        "(()=>{const r=document.querySelector('#close').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()",
      );
      for (const type of ["mouseDown", "mouseUp"])
        voice.webContents.sendInputEvent({
          type,
          ...point,
          button: "left",
          clickCount: 1,
        });
      await Promise.race([
        closed,
        new Promise((_, reject) =>
          setTimeout(() => reject(Error("录音窗口关闭按钮无响应")), 2000),
        ),
      ]);
    }
    assert.equal(voice.isDestroyed(), true);
    await pet.webContents.executeJavaScript(
      "treehole.command('tools','close')",
    );
    const saved = await chatWindow.webContents.executeJavaScript(
      `window.treehole.command("memory-save",{content:"冒烟记忆",level:"工作",reason:"验证",pinned:false,allowed:false,expires:null})`,
    );
    assert.equal(saved.ok, true, saved.error?.message);
    const listed = await run(`window.treehole.command("memory-list")`);
    const item = listed.data.find((row) => row.content === "冒烟记忆");
    assert.equal(item.source, "聊天确认");
    assert.equal(
      (
        await run(
          `window.treehole.command("memory-delete",${JSON.stringify(item.id)})`,
        )
      ).ok,
      true,
    );
    chatWindow.hide();
    const hiddenSearch = await chatWindow.webContents.executeJavaScript(
      'window.treehole.command("chat-send","知乎搜盆栽")',
    );
    assert.equal(hiddenSearch.ok, false);
    const reopened = await pet.webContents.executeJavaScript(
      'window.treehole.command("chat-open")',
    );
    assert.ok(reopened.ok && chatWindow.isVisible(), "从桌宠重新打开聊天");
    await require("./chat-zhihu-smoke.cjs")(
      chatWindow,
      main,
      process.argv.includes("--live-zhihu"),
    );
    chatWindow.close();
    if (backgroundStart) pet.hide();
    else pet.showInactive();
    const chatUi = await run(
      `({form:!!document.querySelector('#chat-form'),config:!!document.querySelector('#model-form')})`,
    );
    assert.equal(chatUi.form, false);
    assert.equal(chatUi.config, true);
    const emptyChat = await run(`window.treehole.command('chat-send','')`);
    assert.equal(emptyChat.ok, false);
    const chatSnapshot = await run(`window.treehole.command('snapshot')`);
    assert.ok(chatSnapshot.data.chat);
    assert.equal(Object.hasOwn(chatSnapshot.data.chat.config, "apiKey"), false);
    if (backgroundStart) {
      assert.equal(main.isVisible(), false);
      assert.equal(pet.isVisible(), false);
    }
    assert.equal(background.tray.isDestroyed(), false);
    background.showMain();
    main.close();
    assert.equal(main.isDestroyed(), false);
    assert.equal(main.isVisible(), false);
    assert.equal(
      host.list().every((m) => m.status === "running"),
      true,
    );
    background.menu.getMenuItemById("show-main").click();
    assert.equal(main.isVisible(), true);
    const hidden = await run(`window.treehole.command('background')`);
    assert.equal(hidden.ok, true);
    assert.equal(main.isVisible(), false);
    assert.equal(pet.isVisible(), false);
    app.emit("second-instance");
    assert.equal(main.isVisible(), true);
    background.menu.getMenuItemById("show-pet").click();
    assert.equal(pet.isVisible(), true);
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
    await run(
      `window.treehole.command('module',{id:'pet-presence',enabled:false})`,
    );
    const paused = await pet.webContents.executeJavaScript(
      `window.treehole.command('snapshot').then(r=>r.data.petState)`,
    );
    assert.equal(paused.active, false);
    assert.equal(paused.text, "");
    await run(
      `window.treehole.command('module',{id:'pet-presence',enabled:true})`,
    );
    await run(`window.treehole.command('preview')`);
    const presence = await pet.webContents.executeJavaScript(
      `window.treehole.command('snapshot').then(r=>r.data.petState)`,
    );
    assert.equal(presence.mode, "bubble");
    assert.equal(presence.active, true);
    await pet.webContents.executeJavaScript(
      `document.querySelector('#motion').click()`,
    );
    assert.equal(
      await pet.webContents.executeJavaScript(
        `document.body.classList.contains('reduced-motion')`,
      ),
      true,
    );
    await pet.webContents.executeJavaScript(
      `document.querySelector('#motion').click()`,
    );
    const loaded = await pet.webContents.executeJavaScript(
      `Array.from(document.querySelectorAll('.wenwen img')).every(img=>img.complete&&img.naturalWidth>0)`,
    );
    assert.equal(loaded, true, "问问两帧图片应加载成功");
    assert.equal(
      await pet.webContents.executeJavaScript(
        `getComputedStyle(document.querySelector('.wenwen')).getPropertyValue('-webkit-app-region')`,
      ),
      "no-drag",
    );
    const petCommand = (name, value) =>
      pet.webContents.executeJavaScript(
        `window.treehole.command(${JSON.stringify(name)},${JSON.stringify(value)})`,
      );
    await popup();
    await toolJs("document.querySelector('#actions-toggle').click()");
    await capture(tools, "actions");
    assert.equal(
      await toolJs(
        "document.querySelector('#menu').hidden && !document.querySelector('#actions').hidden && document.querySelectorAll('[data-pet-action]').length===13",
      ),
      true,
    );
    assert.equal(
      await toolJs(
        "document.body.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight+1",
      ),
      true,
    );
    await toolJs(
      "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))",
    );
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(tools.isVisible(), false);
    const systemStill = await pet.webContents.executeJavaScript(
      "matchMedia('(prefers-reduced-motion: reduce)').matches",
    );
    for (const grip of ["tail", "ear"]) {
      assert.equal((await petCommand("pet-drag", grip)).ok, true);
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(
        await pet.webContents.executeJavaScript(`document.body.dataset.grip`),
        grip,
      );
      assert.equal(
        await pet.webContents.executeJavaScript(
          `getComputedStyle(document.querySelector('.wenwen-pose')).animationName`,
        ),
        systemStill ? "none" : grip === "tail" ? "held-tail" : "held-ear",
      );
      const held = await pet.webContents.executeJavaScript(`(async()=>{
        const image=document.querySelector('.wenwen-held'); const loaded=image && getComputedStyle(image).backgroundImage.includes('wenwen-held.png');
        const sheet=getComputedStyle(document.querySelector('.wenwen-held'));
        return {loaded,display:sheet.display,position:sheet.backgroundPositionX,awake:getComputedStyle(document.querySelector('.wenwen-awake')).opacity};
      })()`);
      assert.equal(held.loaded, true);
      assert.equal(held.display, "block");
      assert.equal(held.position, grip === "tail" ? "0%" : "100%");
      assert.equal(held.awake, "0");
      fs.writeFileSync(
        path.join(out, "grip-" + grip + ".png"),
        (await pet.webContents.capturePage()).toPNG(),
      );
    }
    assert.equal((await petCommand("pet-drag", true)).ok, true);
    const dragY = pet.getPosition()[1] - 80;
    pet.setPosition(pet.getPosition()[0], dragY);
    assert.equal((await petCommand("pet-drag", false)).ok, true);
    const landingDeadline = Date.now() + 3500;
    let phase;
    do {
      phase = (await run("window.treehole.command('snapshot')")).data.petAir
        .phase;
      if (phase === "ground") break;
      await new Promise((resolve) => setTimeout(resolve, 30));
    } while (Date.now() < landingDeadline);
    assert.equal(phase, "ground", "先验证下落和着地动作已结束");
    const groundArea = require("electron").screen.getDisplayMatching(
      pet.getBounds(),
    ).workArea;
    const groundMode = (await run(`window.treehole.command('snapshot')`)).data
      .petState.mode;
    assert.equal(
      pet.getPosition()[1],
      require("../packages/core-services/pet-travel.cjs").groundPosition(
        groundArea,
        groundMode,
      ),
    );
    assert.equal(
      (await run(`window.treehole.command('pet-drag',true)`)).ok,
      false,
    );
    // 实际原生窗口移动、双向边缘停步与减少动态效果。
    const area = require("electron").screen.getDisplayMatching(
      pet.getBounds(),
    ).workArea;
    const savedBounds = pet.getBounds();
    await pet.webContents.executeJavaScript(
      `document.querySelector('#motion').checked=false; window.treehole.command('pet-motion-blocked', matchMedia('(prefers-reduced-motion: reduce)').matches)`,
    );
    for (const direction of [-1, 1]) {
      await run(`window.treehole.command('pet-mode','idle')`);
      pet.setPosition(
        direction < 0 ? area.x + area.width - 240 : area.x + 10,
        savedBounds.y,
      );
      await run(`window.treehole.command('pet-mode','run')`);
      const runY = area.y + area.height - 233;
      const runDeadline = Date.now() + 2000;
      while (pet.getPosition()[1] !== runY && Date.now() < runDeadline)
        await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(pet.getPosition()[1], runY);
      const startX = pet.getPosition()[0];
      await new Promise((r) => setTimeout(r, 200));
      if (systemStill) {
        assert.equal(pet.getPosition()[0], startX);
        continue;
      }
      assert.ok(
        (pet.getPosition()[0] - startX) * direction > 0,
        "窗口必须沿朝向移动",
      );
      pet.setPosition(
        direction < 0 ? area.x + 2 : area.x + area.width - 232,
        savedBounds.y,
      );
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(
        (await run(`window.treehole.command('snapshot')`)).data.petTravel.phase,
        "braking",
      );
      await new Promise((r) => setTimeout(r, 750));
      assert.equal(
        (await run(`window.treehole.command('snapshot')`)).data.petTravel.phase,
        "stopped",
      );
      const stoppedX = pet.getPosition()[0];
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(pet.getPosition()[0], stoppedX);
    }
    await pet.webContents.executeJavaScript(
      `window.treehole.command('pet-motion-blocked', true)`,
    );
    await run(`window.treehole.command('pet-mode','run')`);
    const pausedX = pet.getPosition()[0];
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(pet.getPosition()[0], pausedX);
    await run(`window.treehole.command('pet-mode','idle')`);
    pet.setBounds(savedBounds);
    await pet.webContents.executeJavaScript(
      `window.treehole.command('pet-motion-blocked', false)`,
    );
    const beforeMotion = await run(`window.treehole.command('snapshot')`);
    for (const mode of [
      "idle",
      "blink",
      "gaze",
      "sway",
      "stretch",
      "hop",
      "run",
      "crawl",
      "scratch",
      "hug-icon",
      "nibble-icon",
      "rest",
    ]) {
      await pet.webContents.executeJavaScript(
        `document.querySelector('#actions-panel').hidden=true;document.querySelector('#actions-toggle').click();document.querySelector('[data-pet-action="${mode}"]').click()`,
      );
      const selected = await run(`window.treehole.command('snapshot')`);
      await new Promise((r) => setTimeout(r, 40));
      const settled = await run(`window.treehole.command('snapshot')`);
      assert.equal(selected.ok, true);
      assert.equal(settled.data.petState.mode, mode);
      assert.equal(settled.data.petMotion, mode);
      assert.equal(
        await pet.webContents.executeJavaScript(
          `document.querySelector('[data-pet-action="${mode}"]').getAttribute('aria-pressed')`,
        ),
        "true",
      );
      assert.equal(
        await pet.webContents.executeJavaScript(`new Promise(resolve=>{
          const deadline=Date.now()+2000;
          const check=()=>{if(document.body.dataset.mode==='${mode}'||Date.now()>=deadline)resolve(document.body.dataset.mode);else setTimeout(check,20);};check();
        })`),
        mode,
      );
    }
    await pet.webContents.executeJavaScript(
      `document.querySelector('[data-pet-action="auto"]').click()`,
    );
    assert.equal(
      (await run(`window.treehole.command('snapshot')`)).data.petMotion,
      "auto",
    );
    await pet.webContents.executeJavaScript(
      `document.querySelector('#actions-toggle').click()`,
    );
    for (const interactionMode of ["hug-icon", "nibble-icon"]) {
      await run(`window.treehole.command('pet-mode','${interactionMode}')`);
      await pet.webContents.executeJavaScript(
        `new Promise(resolve=>{const end=Date.now()+500;const check=()=>document.body.dataset.mode==='${interactionMode}'||Date.now()>end?resolve():setTimeout(check,10);check()})`,
      );
      const interaction = await pet.webContents.executeJavaScript(`({
        mode: document.body.dataset.mode,
        display: getComputedStyle(document.querySelector('.desktop-icon-target')).display,
        animation: getComputedStyle(document.querySelector('.wenwen-pose')).animationName
      })`);
      assert.equal(interaction.mode, interactionMode);
      assert.equal(interaction.display, "none");
      const target = (await run(`window.treehole.command('snapshot')`)).data
        .iconInteraction;
      assert.ok(target, "真实桌面图标必须已定位");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.deepEqual(pet.getPosition(), [
        Math.round(target.to.x),
        Math.round(target.to.y),
      ]);
      const sprite = await pet.webContents.executeJavaScript(`(async()=>{
        const img=new Image();img.src='wenwen-interaction.png';await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        const pixels=ctx.getImageData(0,0,img.width,img.height).data;
        let transparent=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]===0)transparent++;
        return {width:img.width,height:img.height,transparent:transparent/(img.width*img.height),shown:document.body.classList.contains('interacting'),frame:document.querySelector('.wenwen-interaction').dataset.frame};
      })()`);
      assert.equal(sprite.width, 1536);
      assert.equal(sprite.height, 1024);
      assert.ok(sprite.transparent > 0.5);
      assert.equal(sprite.shown, true);
      assert.ok(
        Number(sprite.frame) >= (interactionMode === "hug-icon" ? 0 : 3),
      );
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const settled = await pet.webContents.executeJavaScript(
        `document.querySelector('.wenwen-interaction').dataset.frame`,
      );
      if (interactionMode === "hug-icon") assert.equal(settled, "2");
      else if (systemStill) assert.equal(settled, "3");
      else {
        await new Promise((resolve) => setTimeout(resolve, 360));
        assert.notEqual(
          await pet.webContents.executeJavaScript(
            `document.querySelector('.wenwen-interaction').dataset.frame`,
          ),
          settled,
        );
      }
      fs.writeFileSync(
        path.join(out, interactionMode + ".png"),
        (await pet.webContents.capturePage()).toPNG(),
      );
    }
    for (const animalMode of ["run", "crawl", "scratch"]) {
      await run(`window.treehole.command('pet-mode','${animalMode}')`);
      const frame = await pet.webContents.executeJavaScript(`(async()=>{
        const deadline=Date.now()+2000;while(document.body.dataset.mode!=='${animalMode}'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
        const sheet=document.querySelector('.wenwen-animal');
        const image=new Image();image.src='wenwen-animal.png';await image.decode();
        const style=getComputedStyle(sheet);const before=style.backgroundPositionX;
        await new Promise(r=>setTimeout(r,450));
        return {loaded:image.naturalWidth>0,display:style.display,animation:style.animationName,before,after:getComputedStyle(sheet).backgroundPositionX};
      })()`);
      assert.equal(frame.loaded, true);
      assert.equal(frame.display, systemStill ? "none" : "block");
      assert.equal(frame.animation, systemStill ? "none" : "animal-frames");
      if (systemStill) assert.equal(frame.before, frame.after);
      else assert.notEqual(frame.before, frame.after);
      await new Promise((r) => setTimeout(r, 100));
      fs.writeFileSync(
        path.join(out, "wenwen-" + animalMode + ".png"),
        (await pet.webContents.capturePage()).toPNG(),
      );
      await pet.webContents.executeJavaScript(
        `document.querySelector('#motion').click()`,
      );
      assert.equal(
        await pet.webContents.executeJavaScript(
          `getComputedStyle(document.querySelector('.wenwen-animal')).display`,
        ),
        "none",
      );
      await pet.webContents.executeJavaScript(
        `document.querySelector('#motion').click()`,
      );
    }
    await run(`window.treehole.command('pet-mode','rest')`);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(
      await pet.webContents.executeJavaScript(
        `getComputedStyle(document.querySelector('.wenwen-rest')).opacity`,
      ),
      "1",
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    fs.writeFileSync(
      path.join(out, "wenwen-rest.png"),
      (await pet.webContents.capturePage()).toPNG(),
    );
    const badMotion = await run(
      `window.treehole.command('pet-mode','recording')`,
    );
    assert.equal(badMotion.ok, false);
    const afterMotion = await run(`window.treehole.command('snapshot')`);
    assert.deepEqual(afterMotion.data.usage, beforeMotion.data.usage);
    await run(`window.treehole.command('pet-mode','auto')`);
    const beforeDecision = await run(`window.treehole.command('snapshot')`);
    const savedSwitch = await run(`(async()=>{
      const f=document.querySelector('#settings-form'), box=f.elements.proactiveEnabled;
      const before=box.checked;
      box.click(); f.requestSubmit();
      for(let i=0;i<50;i++){if((await window.treehole.command('snapshot')).data.settings.proactiveEnabled!==before)break;await new Promise(r=>setTimeout(r,20));}
      const saved=(await window.treehole.command('snapshot')).data.settings.proactiveEnabled;
      const label=document.querySelector('#autonomy-saved').textContent;
      const beforeUsage=(await window.treehole.command('snapshot')).data.usage;
      const simulated=(await window.treehole.command('autonomy-check','simulate-idle')).data;
      const afterUsage=(await window.treehole.command('snapshot')).data.usage;
      await window.treehole.command('settings',{proactiveEnabled:before});
      return {before,saved,label,simulated,beforeUsage,afterUsage};
    })()`);
    assert.notEqual(savedSwitch.saved, savedSwitch.before);
    assert.equal(
      savedSwitch.label,
      savedSwitch.saved ? "已保存：允许主动开口" : "已保存：主动开口已关闭",
    );
    assert.equal(savedSwitch.simulated.idleSeconds, 300);
    assert.deepEqual(savedSwitch.beforeUsage, savedSwitch.afterUsage);
    const decision = await run(`window.treehole.command('autonomy-check')`);
    assert.equal(decision.ok, true);
    assert.equal(decision.data.automatic, false);
    assert.ok(Number.isFinite(decision.data.idleSeconds));
    const afterDecision = await run(`window.treehole.command('snapshot')`);
    assert.deepEqual(afterDecision.data.usage, beforeDecision.data.usage);
    await run(
      `window.treehole.command('module',{id:'autonomy',enabled:false})`,
    );
    const disabledDecision = await run(
      `window.treehole.command('autonomy-check')`,
    );
    assert.equal(disabledDecision.data.candidate.action, "nothing");
    const stoppedMotion = await run(
      `window.treehole.command('pet-mode','hop')`,
    );
    assert.equal(stoppedMotion.ok, false);
    assert.equal(
      await pet.webContents.executeJavaScript(
        `window.treehole.command('snapshot').then(r=>r.data.petState.mode)`,
      ),
      "idle",
    );
    await run(`window.treehole.command('module',{id:'autonomy',enabled:true})`);
    await run(
      `document.querySelector('[data-pane="advanced"]').click(); document.querySelector('#autonomy-check').click()`,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.match(
      await run(`document.querySelector('#autonomy-result').textContent`),
      /保持安静|适合轻声询问/,
    );
    fs.writeFileSync(
      path.join(out, "autonomy.png"),
      (await main.webContents.capturePage()).toPNG(),
    );
    console.log("IPC, autonomy, pet lifecycle and UI checks passed");
    await run(`document.querySelector('[data-view="settings"]').click()`);
    main.restore();
    main.show();
    main.focus();
    await run(
      "document.querySelector('[data-view=rhythm]').click();document.querySelector('#reduce').click()",
    );
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(
      await pet.webContents.executeJavaScript(
        "document.querySelector('#motion').checked",
      ),
      true,
    );
    await run("document.querySelector('#reduce').click()");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(
      await pet.webContents.executeJavaScript(
        "document.querySelector('#motion').checked",
      ),
      false,
    );
    const native = main.getBounds();
    for (const size of [
      [980, 700],
      [1180, 820],
    ]) {
      main.setSize(...size);
      for (const key of [
        "home",
        "rhythm",
        "memory",
        "settings",
        "model",
        "privacy",
        "modules",
        "advanced",
      ]) {
        await run(
          `document.querySelector('[data-view=${key}], [data-pane=${key}]').click()`,
        );
        assert.ok(
          await run(
            "document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+2",
          ),
          key,
        );
        if (size[0] === 1180 || key === "rhythm")
          await capture(main, key + size[0]);
      }
    }
    main.setBounds(native);
    await run("document.querySelector('nav [data-view=home]').click()");
    await require("./zhihu-account-smoke.cjs")(main);
    await require("./zhihu-smoke.cjs")(main);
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
            "真实托盘创建与菜单恢复",
            "关闭工作台保留模块运行",
            "后台 IPC 隐藏双窗口",
            "重复启动恢复工作台事件",
          ],
          ...result,
        },
        null,
        2,
      ),
    );
    console.log("Electron smoke passed");
    background.menu.getMenuItemById("quit").click();
  } catch (e) {
    fs.writeFileSync(path.join(out, "smoke-error.txt"), String(e.stack));
    console.error(e);
    app.exit(1);
  }
};
