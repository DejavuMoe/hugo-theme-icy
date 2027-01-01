import { closeWithInvoker } from "./popover-layout.js";

export function initMenu() {
  const nav = document.getElementById("site-nav");
  const toggle = document.querySelector(".menu-toggle");
  if (!nav || !toggle) return;

  let pointer = false;
  document.addEventListener("pointerdown", () => { pointer = true; }, { capture: true, passive: true });
  document.addEventListener("keydown", () => { pointer = false; }, { capture: true });

  closeWithInvoker(nav, toggle);

  nav.addEventListener("toggle", (event) => {
    if (event.newState === "closed" && pointer && toggle.matches(":focus-visible")) {
      toggle.blur();
    }
  });
}
