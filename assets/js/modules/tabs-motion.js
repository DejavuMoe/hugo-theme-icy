import { prefersReducedMotion } from "./dom.js";
import { FADE_MS, duration, fadeAway, markerBox, settle, travel } from "./motion.js";

const leaving = new WeakMap();
const trips = new WeakMap();

export function changeTab({ root, tabs, panels, last, index, keyboard, still }, apply) {
  leaving.get(root)?.();
  const panel = panels[index];
  const old = panels[last];
  if (still || !old || index === last) return apply();
  if (prefersReducedMotion()) {
    apply();
    panel.animate({ opacity: [0, 1] }, FADE_MS);
    return;
  }
  const ms = duration("--duration-panel", keyboard);
  const pill = markerBox(tabs[last]);
  const top = old.getBoundingClientRect().top - root.getBoundingClientRect().top - root.clientTop;
  const { padding } = getComputedStyle(old);
  const height = root.offsetHeight;
  root.classList.add("is-changing");
  settle([root], apply, { ms, content: panel });
  const trip = travel(pill, tabs[index], { axis: "x", ms, squash: 0.15 });
  trips.set(root, trip);
  trip.onfinish = () => {
    if (trips.get(root) === trip) root.classList.remove("is-changing");
  };
  const side = tabs[index].getBoundingClientRect().left > tabs[last].getBoundingClientRect().left ? 1 : -1;
  panel.animate(
    { opacity: [0, 1], translate: [`${side * 0.75}rem 0`, "0 0"] },
    { duration: ms * 0.7, delay: ms * 0.2, easing: "ease-out", fill: "backwards" },
  );
  old.style.cssText = `position:absolute;inset-inline:0;top:${top}px;padding:${padding};display:block;content-visibility:visible;pointer-events:none`;
  old.inert = true;
  leaving.set(root, fadeAway(old, {
    ms,
    by: height - root.offsetHeight,
    end: () => {
      old.removeAttribute("style");
      old.inert = false;
    },
  }));
}
