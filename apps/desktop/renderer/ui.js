const modes = [
  ["auto", "AI 自主", "sparkles"],
  ["idle", "安静待机", "pause"],
  ["blink", "眨眼", "eye"],
  ["gaze", "张望", "search"],
  ["sway", "摇摆", "waves"],
  ["stretch", "伸展", "move-up"],
  ["hop", "小跳", "arrow-up"],
  ["rest", "休息", "moon"],
  ["run", "跑动", "wind"],
  ["crawl", "爬行", "paw-print"],
  ["scratch", "挠头", "hand"],
  ["hug-icon", "抱住图标", "box"],
  ["nibble-icon", "啃咬图标", "box"],
];
function icon(name) {
  const node = document.createElement("img");
  node.src = "icons/" + name + ".svg";
  node.className = "icon";
  node.alt = "";
  return node;
}
for (const el of document.querySelectorAll("[data-icon]"))
  el.prepend(icon(el.dataset.icon));
function ask(title, message, action, danger = false) {
  const d = document.createElement("dialog");
  d.innerHTML =
    '<form method="dialog"><div class="line"><img width="30" alt="" src="wenwen.png"><h2 id="ask-title"></h2></div><p></p><footer><button autofocus>取消</button><button value="yes"></button></footer></form>';
  d.setAttribute("aria-labelledby", "ask-title");
  d.querySelector("h2").textContent = title;
  d.querySelector("p").textContent = message;
  const ok = d.querySelector("[value=yes]");
  ok.textContent = action;
  ok.className = danger ? "danger" : "primary";
  document.body.append(d);
  return new Promise((resolve) => {
    d.onclose = () => {
      d.remove();
      resolve(d.returnValue === "yes");
    };
    d.showModal();
  });
}
