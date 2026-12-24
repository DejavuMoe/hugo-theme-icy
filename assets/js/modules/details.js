/**
 * Opening and closing details blocks in browsers without `interpolate-size`
 * (Firefox, Safari), where the CSS in details.css has nothing to animate: the
 * page below slides to its place instead of jumping. The native disclosure
 * does the rest, including keeping one block of an accordion open.
 */
import { duration, fadeAway, settle } from "./motion.js";
import { prefersReducedMotion } from "./dom.js";

const leaving = new WeakMap(); // card -> takes away its text, still fading out

export function initDetails() {
  if (CSS.supports("interpolate-size", "allow-keywords")) return;
  document.addEventListener("click", (event) => {
    const summary = event.target.closest?.(".details > summary");
    if (!summary || event.defaultPrevented || event.target.closest("a, button") || prefersReducedMotion()) return;
    event.preventDefault();
    const card = summary.parentElement;
    const name = card.getAttribute("name");
    // Opening one block of an accordion closes the open one.
    const partner = name && !card.open && document.querySelector(`.details[open][name="${CSS.escape(name)}"]`);
    const text = (block) => block.querySelector(".details-content");
    const content = text(card);
    const closing = card.open ? card : partner;
    const height = closing?.offsetHeight;
    const ms = duration("--duration-panel", event.detail === 0);
    leaving.get(card)?.();
    settle(partner ? [partner, card] : [card], () => { card.open = !card.open; }, { ms, content });
    if (card.open) content.animate({ opacity: [0, 1] }, { duration: ms * 0.6, delay: ms * 0.3, fill: "backwards" });
    if (!closing) return;
    closing.classList.add("is-closing");
    leaving.set(closing, fadeAway(text(closing), {
      ms,
      by: height - closing.offsetHeight,
      end: () => closing.classList.remove("is-closing"),
    }));
  });
}
