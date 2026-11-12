function render(s) {
  document.querySelector("#bubble").textContent = s.bubble;
  document.body.classList.toggle(
    "paused",
    !s.modules.some((m) => m.id === "pet-presence" && m.status === "running"),
  );
}
window.treehole.subscribe(render);
window.treehole.command("snapshot").then((r) => {
  if (r.ok) render(r.data);
});
document.querySelector("#open").onclick = () =>
  window.treehole.command("show-main");
