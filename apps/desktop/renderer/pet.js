function render(s) {
  const state = s.petState;
  document.body.dataset.direction = String(s.petTravel?.direction || -1);
  document.body.dataset.travel = s.petTravel?.phase || "idle";
  const selector = document.querySelector("#pet-mode");
  if (document.activeElement !== selector) selector.value = s.petMotion;
  selector.disabled =
    !state.active ||
    !s.modules.some((m) => m.id === "autonomy" && m.status === "running");
  const bubble = document.querySelector("#bubble");
  bubble.textContent = state.text;
  bubble.hidden = !state.text;
  document.body.dataset.mode = state.mode;
  document.body.classList.toggle("paused", !state.active || document.hidden);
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
};
const reduced = localStorage.getItem("petReducedMotion") === "true";
document.querySelector("#motion").checked = reduced;
document.body.classList.toggle("reduced-motion", reduced);

document.querySelector("#pet-mode").onchange = async (e) => {
  const r = await window.treehole.command("pet-mode", e.target.value);
  if (r.ok) {
    latest = r.data;
    render(latest);
  }
};

function syncMotionBlock() {
  window.treehole.command(
    "pet-motion-blocked",
    document.querySelector("#motion").checked ||
      document.hidden ||
      document.querySelector(".pet-stage").matches(":hover"),
  );
}
document.querySelector("#motion").addEventListener("change", syncMotionBlock);
document.addEventListener("visibilitychange", syncMotionBlock);
document
  .querySelector(".pet-stage")
  .addEventListener("mouseenter", syncMotionBlock);
document
  .querySelector(".pet-stage")
  .addEventListener("mouseleave", syncMotionBlock);
syncMotionBlock();
