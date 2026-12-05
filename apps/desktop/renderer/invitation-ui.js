function invitationControls(container) {
  const actions = container.querySelector("[data-invite-actions]");
  let current = null;
  let held = false;
  function syncHold() {
    const next =
      !!current &&
      !document.hidden &&
      (container.matches(":hover") ||
        (document.hasFocus() && container.matches(":focus-within")));
    if (held === next) return;
    held = next;
    if (current)
      window.treehole.command("invitation-hold", { id: current, hold: held });
  }
  for (const event of ["pointerenter", "pointerleave", "focusin", "focusout"])
    container.addEventListener(event, () => queueMicrotask(syncHold));
  for (const event of ["blur", "focus"])
    window.addEventListener(event, syncHold);
  document.addEventListener("visibilitychange", syncHold);
  for (const button of actions.querySelectorAll("[data-invite]")) {
    button.onclick = () => {
      if (current)
        window.treehole.command("invitation-respond", {
          id: current,
          choice: button.dataset.invite,
        });
    };
  }
  return (invitation) => {
    const id = invitation?.id ?? null;
    if (id !== current) held = false;
    current = id;
    actions.hidden = !id;
    syncHold();
  };
}
