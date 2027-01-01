import { initDetails } from "./modules/details.js";
import { slideMarker } from "./modules/motion.js";
import { provideMotion } from "./modules/motion-kit.js";
import { initPageLeave } from "./modules/page-leave.js";
import { initPageReveal } from "./modules/page-reveal.js";
import { changeTab } from "./modules/tabs-motion.js";
import { createMotion } from "./modules/viewer-motion.js";

if ("onpageswap" in window) {
  initPageLeave();
  initPageReveal();
}
initDetails();
provideMotion({ changeTab, createMotion, slideMarker });
