export const KEY = "icy:page";
const READY = "icy:motion";

export const kit = () => globalThis.__icyMotion;

export function whenMotion(fn) {
  if (kit()) fn(kit());
  else document.addEventListener(READY, () => fn(kit()), { once: true });
}

export function provideMotion(functions) {
  globalThis.__icyMotion = functions;
  document.dispatchEvent(new Event(READY));
}
