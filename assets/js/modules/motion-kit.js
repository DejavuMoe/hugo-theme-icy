/**
 * The way from a page's own scripts to the motion script (assets/js/motion.js),
 * which head/motion.js loads at the first sign of a reader. Until it is there,
 * and if it never comes, states simply change without moving.
 */

/** sessionStorage key: what was touched on the page being left. */
export const KEY = "icy:page";
const READY = "icy:motion";

/** The motion script's functions, or undefined. */
export const kit = () => globalThis.__icyMotion;

/** Run fn(kit) once the motion script is there. */
export function whenMotion(fn) {
  if (kit()) fn(kit());
  else document.addEventListener(READY, () => fn(kit()), { once: true });
}

export function provideMotion(functions) {
  globalThis.__icyMotion = functions;
  document.dispatchEvent(new Event(READY));
}
