const renderInvitation = invitationControls(document.querySelector("#bubble"));
function render(s) {
  const state = s.petState;
  if (s.toolsPage !== undefined)
    document
      .querySelector("#tools-toggle")
      .setAttribute(
        "aria-expanded",
        String(!!s.toolsPage || !document.querySelector("#pet-tools").hidden),
      );
  wenwenMotion.before(
    state.mode,
    s.petAir,
    s.petTravel,
    s.iconInteraction,
    state.active,
  );
  document.body.dataset.air = s.petAir?.phase || "ground";
  document.body.dataset.grip = s.petAir?.grip || "body";
  document.body.dataset.direction = String(s.petTravel?.direction || -1);
  document.body.dataset.travel = s.petTravel?.phase || "idle";
  const selector = document.querySelector("#pet-mode");
  if (document.activeElement !== selector) selector.value = s.petMotion;
  selector.disabled =
    !state.active ||
    !s.modules.some((m) => m.id === "autonomy" && m.status === "running");
  for (const button of document.querySelectorAll("[data-pet-action]")) {
    button.disabled = selector.disabled;
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.petAction === s.petMotion),
    );
  }
  const bubble = document.querySelector("#bubble");
  document.querySelector("#guess-choices").hidden = !s.guessId;
  const label = document.querySelector("#bubble-text");
  if (label.textContent !== state.text) label.textContent = state.text;
  bubble.hidden = !state.text;
  renderInvitation(s.invitation);
  document.body.dataset.mode = state.mode;
  document.body.dataset.automatic = String(s.petMotion === "auto");
  const status = document.querySelector("#action-status");
  if (s.motionStatus && status.textContent !== s.motionStatus)
    status.textContent = s.motionStatus;
  document.body.classList.toggle("paused", !state.active || document.hidden);
  expressiveActions.update();
}
let latest;
window.treehole.subscribe((s) => {
  latest = s;
  render(s);
});
window.treehole.command("snapshot").then((r) => {
  if (r.ok) {
    latest = r.data;
    render(latest);
  }
});
document.addEventListener("visibilitychange", () => {
  if (latest) render(latest);
});
document.querySelector("#open").onclick = () =>
  window.treehole.command("show-main");
document.querySelector("#motion").onchange = (e) => {
  localStorage.setItem("petReducedMotion", String(e.target.checked));
  document.body.classList.toggle("reduced-motion", e.target.checked);
  expressiveActions.update();
};
const reduced = localStorage.getItem("petReducedMotion") === "true";
document.querySelector("#motion").checked = reduced;
document.body.classList.toggle("reduced-motion", reduced);

let lastActionRequest = 0;
async function triggerAction(mode) {
  const request = ++lastActionRequest;
  const repeat = latest?.petState.mode === mode;
  const r = await window.treehole.command("pet-mode", mode);
  if (request !== lastActionRequest) return;
  if (r.ok) {
    latest = r.data;
    render(latest);
    if (repeat) expressiveActions.replay(mode);
    const restoreFocus = document.activeElement?.closest(
      "#actions-panel, #pet-tools",
    );
    setToolsOpen(false);
    if (restoreFocus) toolsToggle.focus({ preventScroll: true });
  }
  document.querySelector("#action-status").textContent = r.ok
    ? `已切换：${document.querySelector(`#pet-mode option[value="${mode}"]`).textContent}`
    : r.error?.message || "动作触发失败";
}
document.querySelector("#pet-mode").onchange = (e) =>
  triggerAction(e.target.value);
for (const option of document.querySelector("#pet-mode").options) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = option.textContent;
  button.dataset.petAction = option.value;
  if (option.value === "auto")
    button.title = "使用当前模型安排动作，消耗模型额度。选择其他动作可关闭。";
  button.disabled = true;
  button.setAttribute("aria-pressed", "false");
  button.onclick = () => triggerAction(option.value);
  document.querySelector("#action-buttons").append(button);
}
document.querySelector("#actions-toggle").onclick = () => {
  const panel = document.querySelector("#actions-panel");
  panel.hidden = !panel.hidden;
  document
    .querySelector("#actions-toggle")
    .setAttribute("aria-expanded", String(!panel.hidden));
};
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    document.querySelector("#actions-panel").hidden = true;
    document
      .querySelector("#actions-toggle")
      .setAttribute("aria-expanded", "false");
  }
});

const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
function syncMotionBlock() {
  const still =
    systemMotion.matches || document.querySelector("#motion").checked;
  window.treehole.command(
    "pet-reduced-motion",
    document.querySelector("#motion").checked,
  );
  window.treehole.command(
    "pet-motion-blocked",
    still ||
      document.hidden ||
      document.querySelector(".pet-stage").matches(":hover"),
  );
}
systemMotion.addEventListener("change", syncMotionBlock);
document.querySelector("#motion").addEventListener("change", syncMotionBlock);
document.addEventListener("visibilitychange", syncMotionBlock);
document
  .querySelector(".pet-stage")
  .addEventListener("mouseenter", syncMotionBlock);
document
  .querySelector(".pet-stage")
  .addEventListener("mouseleave", syncMotionBlock);
syncMotionBlock();

const petCharacter = document.querySelector(".wenwen");
petCharacter.addEventListener("mouseenter", () => {
  if (latest?.petState?.text) window.treehole.command("pet-hover", true);
});

const draggablePet = document.querySelector(".wenwen");
let dragPointer;
draggablePet.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || dragPointer !== undefined) return;
  event.preventDefault();
  dragPointer = event.pointerId;
  draggablePet.setPointerCapture(event.pointerId);
  const grip = event.target.closest("[data-grip]")?.dataset.grip || "body";
  wenwenMotion.before(
    latest?.petState.mode,
    { phase: "held", grip },
    null,
    null,
    latest?.petState.active,
  );
  document.body.classList.add("dragging");
  document.body.dataset.grip = grip;
  document.body.dataset.air = "held";
  window.treehole.command("pet-drag", grip);
});
function finishDrag() {
  if (dragPointer === undefined) return;
  const pointer = dragPointer;
  dragPointer = undefined;
  if (draggablePet.hasPointerCapture(pointer))
    draggablePet.releasePointerCapture(pointer);
  document.body.classList.remove("dragging");
  window.treehole.command("pet-drag", false);
  syncMotionBlock();
}
draggablePet.addEventListener("pointerup", finishDrag);
draggablePet.addEventListener("pointercancel", finishDrag);
draggablePet.addEventListener("lostpointercapture", finishDrag);
window.addEventListener("blur", finishDrag);

// Six anatomical poses share one fixed forepaw anchor. Only blend nearby frames.
const interactionLayer = document.querySelector(".wenwen-interaction");
const interactionFrames = Array.from({ length: 6 }, (_, index) => {
  const frame = document.createElement("span");
  frame.style.backgroundPosition =
    (index % 3) * 50 + "% " + (index < 3 ? 0 : 100) + "%";
  interactionLayer.append(frame);
  return frame;
});
let lastInteractionKey = "";
let actionStarted = 0;
function animateInteraction() {
  const state = latest;
  const mode = state?.petState?.mode;
  const active =
    !!state?.iconInteraction &&
    state.petState.active &&
    ["hug-icon", "nibble-icon"].includes(mode) &&
    document.body.dataset.air === "ground" &&
    !document.hidden;
  document.body.classList.toggle("interacting", active);
  if (active) {
    const key = mode + ":" + state.iconInteraction.started;
    if (key !== lastInteractionKey) {
      lastInteractionKey = key;
      actionStarted =
        performance.now() +
        Math.max(0, 900 - (Date.now() - state.iconInteraction.started));
    }
    const still =
      document.body.classList.contains("reduced-motion") ||
      systemMotion.matches;
    const elapsed = Math.max(0, performance.now() - actionStarted);
    let a, b, blend;
    if (still) {
      a = mode === "hug-icon" ? 2 : 3;
      b = a;
      blend = 0;
    } else if (mode === "hug-icon") {
      const progress = Math.min(2, elapsed / 650);
      a = Math.floor(progress);
      b = Math.min(2, a + 1);
      blend = Math.max(0, ((progress % 1) - 0.7) / 0.3);
    } else {
      const sequence = [3, 4, 5, 4];
      const progress = elapsed / 340;
      const slot = Math.floor(progress) % sequence.length;
      a = sequence[slot];
      b = sequence[(slot + 1) % sequence.length];
      blend = Math.max(0, ((progress % 1) - 0.65) / 0.35);
    }
    interactionFrames.forEach((frame, index) => {
      frame.style.opacity = String(
        index === a ? 1 - blend : index === b ? blend : 0,
      );
    });
    interactionLayer.dataset.frame = String(a);
  } else {
    lastInteractionKey = "";
  }
  expressiveActions.update();
  wenwenMotion.paint();
  requestAnimationFrame(animateInteraction);
}
requestAnimationFrame(animateInteraction);

document.querySelector("#chat-open").onclick = () =>
  window.treehole.command("chat-open");
for (const button of document.querySelectorAll("[data-choice]")) {
  button.onclick = () =>
    window.treehole.command("pet-guess", {
      id: latest?.guessId,
      choice: Number(button.dataset.choice),
    });
}

const toolsToggle = document.querySelector("#tools-toggle");
const toolsPanel = document.querySelector("#pet-tools");
const hold = document.querySelector("#voice-hold");
let voicePointer;
function endHold(send) {
  if (voicePointer === undefined) return;
  voicePointer = undefined;
  hold.textContent = "按住说话";
  void window.treehole.command(send ? "voice-release" : "voice-cancel");
}
hold.onpointerdown = (event) => {
  if (event.button !== 0 || voicePointer !== undefined) return;
  event.preventDefault();
  voicePointer = event.pointerId;
  hold.setPointerCapture(voicePointer);
  hold.textContent = "松开发送";
  void window.treehole.command("voice-open");
};
hold.onpointerup = (event) => {
  if (event.pointerId !== voicePointer) return;
  const box = hold.getBoundingClientRect();
  endHold(
    event.clientX >= box.left &&
      event.clientX < box.right &&
      event.clientY >= box.top &&
      event.clientY < box.bottom,
  );
};
hold.onlostpointercapture = hold.onpointercancel = (event) => {
  if (event.pointerId === voicePointer) endHold(false);
};
function setToolsOpen(open) {
  toolsPanel.hidden = !open;
  toolsToggle.setAttribute("aria-expanded", String(open));
  toolsToggle.setAttribute(
    "aria-label",
    open ? "收起问问菜单" : "展开问问菜单",
  );
  if (!open) {
    endHold(false);
    document.querySelector("#actions-panel").hidden = true;
    document
      .querySelector("#actions-toggle")
      .setAttribute("aria-expanded", "false");
  }
}
window.treehole.onRepeat?.((mode) => expressiveActions.replay(mode));
window.treehole.onReduce?.((value) => {
  const box = document.querySelector("#motion");
  box.checked = value;
  box.dispatchEvent(new Event("change"));
});
toolsToggle.onclick = async () => {
  if (!window.treehole.onReduce || !toolsPanel.hidden)
    return setToolsOpen(toolsPanel.hidden);
  const r = await window.treehole.command("tools", "toggle");
  if (!r.ok) setToolsOpen(true);
};
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#tools-toggle, #pet-tools, #actions-panel"))
    setToolsOpen(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !toolsPanel.hidden) {
    setToolsOpen(false);
    toolsToggle.focus();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) setToolsOpen(false);
});
