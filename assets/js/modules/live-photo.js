import { claimMediaFocus, onMediaFocus } from "./media-focus.js";
import { claim } from "./content-ready.js";
import { LIVE_PHOTO_STOP as STOP_EVENT } from "./events.js";

const LONG_PRESS_MS = 300;
const MOVE_TOLERANCE = 10;
const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export function initLivePhotos(root = document) {
  claim(root, "[data-live-photo]", "livephoto").forEach(setup);
}

function setup(figure) {
  const frame = figure.querySelector(".live-photo-frame");
  const video = figure.querySelector(".live-photo-video");
  const badge = figure.querySelector(".live-photo-badge");
  if (!frame || !video || !badge) return;

  let mode = null;
  let press = null;
  let held = false;
  let token = 0;

  const cancelPress = () => {
    if (press) window.clearTimeout(press.timer);
    press = null;
  };

  const stop = () => {
    token++;
    mode = null;
    video.pause();
    video.muted = true;
    figure.classList.remove("is-playing");
    badge.setAttribute("aria-pressed", "false");
  };

  const start = async (withSound) => {
    const run = ++token;
    mode = withSound ? "full" : "preview";
    video.muted = !withSound;
    try {
      video.currentTime = 0;
    } catch {
    }
    figure.classList.add("is-playing");
    badge.setAttribute("aria-pressed", "true");
    try {
      await video.play();
      if (withSound && run === token) claimMediaFocus(video);
    } catch (error) {
      if (run !== token) return;
      if (withSound && error?.name === "NotAllowedError") {
        video.muted = true;
        try {
          await video.play();
          return;
        } catch {
          if (run !== token) return;
        }
      }
      stop();
    }
  };

  video.addEventListener("ended", stop);
  video.addEventListener("error", () => {
    stop();
    figure.dataset.state = "error";
  });
  video.addEventListener("loadstart", () => {
    delete figure.dataset.state;
  });

  figure.addEventListener(STOP_EVENT, () => {
    cancelPress();
    held = false;
    stop();
  });

  frame.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse" && canHover.matches && !reduceMotion.matches && !mode) start(false);
  });
  frame.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse" && mode === "preview") stop();
  });

  frame.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || !event.isPrimary || event.target.closest(".live-photo-badge")) return;
    cancelPress();
    held = false;
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        held = true;
        start(true);
      }, LONG_PRESS_MS),
    };
  });
  frame.addEventListener("pointermove", (event) => {
    if (!press || held || event.pointerId !== press.id) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE) cancelPress();
  });
  const release = (event) => {
    if (!press || event.pointerId !== press.id) return;
    cancelPress();
    if (held && mode === "full") stop();
  };
  frame.addEventListener("pointerup", release);
  frame.addEventListener("pointercancel", release);

  frame.addEventListener("contextmenu", (event) => {
    if (press || held || mode === "full") event.preventDefault();
  });
  frame.addEventListener("dragstart", (event) => event.preventDefault());
  for (const img of frame.querySelectorAll("img")) img.setAttribute("draggable", "false");

  frame.addEventListener("click", (event) => {
    if (held) {
      event.preventDefault();
      event.stopPropagation();
      held = false;
    }
  }, true);

  badge.addEventListener("click", (event) => {
    event.preventDefault();
    if (mode === "full") stop();
    else start(true);
  });

  onMediaFocus((owner) => {
    if (owner !== video && mode === "full") stop();
  });

  badge.hidden = false;
}
