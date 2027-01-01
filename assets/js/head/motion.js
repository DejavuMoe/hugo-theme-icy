import { KEY } from "../modules/motion-kit.js";

const { motion, integrity } = document.currentScript.dataset;
const signs = ["pointerdown", "pointermove", "keydown", "scroll"];
const quiet = { capture: true, passive: true };

function load(blocking = false) {
  for (const sign of signs) removeEventListener(sign, onSign, quiet);
  const script = document.createElement("script");
  script.src = motion;
  if (integrity) {
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
  }
  if (blocking) {
    script.blocking = "render";
    script.fetchPriority = "high";
  } else if (document.prerendering) {
    script.fetchPriority = "low";
  }
  script.onerror = () => {
    script.remove();
    listen();
  };
  document.head.append(script);
}

const onSign = () => load(false);

function listen() {
  for (const sign of signs) addEventListener(sign, onSign, quiet);
}

let handedOver = false;
try {
  handedOver = sessionStorage.getItem(KEY) !== null;
} catch {
}
const needsReveal =
  handedOver &&
  "onpageswap" in window &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;
if (needsReveal) load(true);
else if (document.prerendering) load(false);
else listen();
