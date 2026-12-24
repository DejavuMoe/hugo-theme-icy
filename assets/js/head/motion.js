/**
 * Brings in the motion script (assets/js/motion.js) when it is about to be
 * needed, so pages load without it: at the first sign of a reader, and before
 * the first paint when the page they came from has something to hand over.
 * A classic script in <head>: only a script inserted this early can hold the
 * first paint (`blocking="render"`, in every browser with page transitions).
 */
import { KEY } from "../modules/motion-kit.js";

const { motion, integrity } = document.currentScript.dataset;
const signs = ["pointerdown", "pointermove", "keydown", "scroll"];
const quiet = { capture: true, passive: true };

function load() {
  for (const sign of signs) removeEventListener(sign, load, quiet);
  const script = document.createElement("script");
  script.src = motion;
  if (integrity) {
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
  }
  script.blocking = "render";
  // Offline for a moment: the next sign tries again.
  script.onerror = () => {
    script.remove();
    listen();
  };
  document.head.append(script);
}

function listen() {
  for (const sign of signs) addEventListener(sign, load, quiet);
}

let handedOver = document.prerendering;
try {
  handedOver ||= sessionStorage.getItem(KEY) !== null;
} catch {
  // Storage blocked: nothing is ever handed over.
}
if (handedOver) load();
else listen();
