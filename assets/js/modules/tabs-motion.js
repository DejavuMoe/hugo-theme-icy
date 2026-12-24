/**
 * How tabs change (tabs.js): the pill travels to the chosen tab, its panel
 * comes in from that side, and the card and the page below follow the new
 * height. The state itself changes at once, through apply(); a quick second
 * choice starts from wherever things are.
 */
import { prefersReducedMotion } from "./dom.js";
import { FADE_MS, duration, fadeAway, markerBox, settle, travel } from "./motion.js";

const leaving = new WeakMap(); // tabs -> takes away its last panel, still fading out
const trips = new WeakMap(); // tabs -> its pill's last trip

/** still: no movement (find-in-page opened the panel). */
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
  // Already hidden for everyone but the eye, which sees it fade over the new one.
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
