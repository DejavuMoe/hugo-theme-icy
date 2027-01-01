import { claim } from "./content-ready.js";
import { rafThrottle } from "./dom.js";
import { placeNear } from "./floating.js";

const OPEN_DELAY_MS = 80;
const CLOSE_DELAY_MS = 200;

export function initQrcodes(root = document) {
  claim(root, "[data-qrcode]", "qrcode").forEach(enhance);
}

function enhance(item) {
  const button = item.querySelector(".qrcode-button");
  const card = item.querySelector(".qrcode-card");
  if (!button || !card || typeof card.showPopover !== "function") return;

  let hovered = false;
  let openTimer = 0;
  let closeTimer = 0;
  const isOpen = () => card.matches(":popover-open");

  const place = () => {
    card.dataset.side = placeNear(button, card, true);
  };

  const open = (fromHover) => {
    window.clearTimeout(closeTimer);
    hovered = fromHover;
    card.dataset.placed = "";
    if (!isOpen()) card.showPopover();
    place();
  };
  const close = () => {
    window.clearTimeout(openTimer);
    if (isOpen()) card.hidePopover();
  };

  button.addEventListener("click", (event) => {
    event.preventDefault();
    window.clearTimeout(openTimer);
    if (isOpen() && !hovered) close();
    else open(false);
  });

  const enter = (event) => {
    if (event.pointerType !== "mouse") return;
    window.clearTimeout(closeTimer);
    if (!isOpen()) openTimer = window.setTimeout(() => open(true), OPEN_DELAY_MS);
  };
  const leave = (event) => {
    if (event.pointerType !== "mouse") return;
    window.clearTimeout(openTimer);
    if (hovered) closeTimer = window.setTimeout(close, CLOSE_DELAY_MS);
  };
  for (const el of [button, card]) {
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
  }

  const follow = rafThrottle(() => {
    if (isOpen()) place();
  });
  card.addEventListener("toggle", (event) => {
    if (event.newState === "open") {
      window.addEventListener("scroll", follow, { passive: true });
      window.addEventListener("resize", follow, { passive: true });
    } else {
      hovered = false;
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
    }
  });
}
