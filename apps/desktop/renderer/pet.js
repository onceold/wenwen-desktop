function render(s) {
  const state = s.petState;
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
