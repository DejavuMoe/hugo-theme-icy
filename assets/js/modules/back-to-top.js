import { prefersReducedMotion, rafThrottle } from "./dom.js";

export function initBackToTop() {
  const button = document.querySelector("[data-back-to-top]");
  if (!button) return;
  button.hidden = false;

  let max = null;
  let lastVisible = null;
  let lastProgress = "";

  const update = () => {
    const y = window.scrollY;
    const visible = y > window.innerHeight * 0.8;
    if (visible !== lastVisible) {
      lastVisible = visible;
      button.toggleAttribute("data-visible", visible);
    }
    if (!visible) return;
    max ??= document.documentElement.scrollHeight - window.innerHeight;
    const progress = max > 0 ? Math.min(1, y / max).toFixed(4) : "0";
    if (progress !== lastProgress) {
      lastProgress = progress;
      button.style.setProperty("--progress", progress);
    }
  };
  const schedule = rafThrottle(update);
  const remeasure = () => {
    max = null;
    schedule();
  };

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", remeasure, { passive: true });
  const growth = new ResizeObserver(remeasure);
  growth.observe(document.documentElement);
  if (document.body) growth.observe(document.body);
  schedule();

  button.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    document.getElementById("main")?.focus({ preventScroll: true });
  });
}
