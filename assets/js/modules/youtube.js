import { claimMediaFocus, onMediaFocus } from "./media-focus.js";
import { claim } from "./content-ready.js";

const ORIGIN = "https://www.youtube-nocookie.com";
const PROBE_URL = `${ORIGIN}/favicon.ico`;
const PROBE_TIMEOUT_MS = 5000;

let probe = null;

export function initYouTube(scope = document) {
  for (const root of claim(scope, "[data-youtube]", "youtube")) setup(root);
}

function reachable() {
  probe ??= new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => done(false), PROBE_TIMEOUT_MS);
    function done(ok) {
      window.clearTimeout(timer);
      img.onload = img.onerror = null;
      if (!ok) probe = null;
      resolve(ok);
    }
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.referrerPolicy = "no-referrer";
    img.src = `${PROBE_URL}?_=${Date.now()}`;
  });
  return probe;
}

function setup(root) {
  const frame = root.querySelector(".youtube-frame");
  const poster = root.querySelector(".youtube-poster");
  const message = root.querySelector(".youtube-message");
  const retry = root.querySelector("[data-youtube-retry]");
  if (!frame || !poster) return;
  let iframe = null;
  let pending = null;

  const start = async () => {
    root.classList.add("is-loading");
    if (message) message.hidden = true;
    const params = new URLSearchParams({ autoplay: "1", rel: "0", playsinline: "1", enablejsapi: "1" });
    if (root.dataset.start) params.set("start", root.dataset.start);
    if (root.dataset.end) params.set("end", root.dataset.end);
    const next = document.createElement("iframe");
    next.src = `${ORIGIN}/embed/${root.dataset.id}?${params}`;
    next.title = root.dataset.title || "YouTube";
    next.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    next.allowFullscreen = true;
    next.referrerPolicy = "strict-origin-when-cross-origin";
    poster.replaceWith(next);
    iframe = next;
    root.classList.add("is-playing");
    next.focus();
    claimMediaFocus(next);

    const ok = await reachable();
    root.classList.remove("is-loading");
    if (!ok && iframe === next) {
      next.replaceWith(poster);
      iframe = null;
      root.classList.remove("is-playing");
      if (message) message.hidden = false;
      retry?.focus();
    }
  };

  const load = () => {
    if (iframe || pending) return;
    pending = start().finally(() => {
      pending = null;
    });
  };

  poster.addEventListener("click", (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    load();
  });
  retry?.addEventListener("click", load);

  onMediaFocus((owner) => {
    if (iframe && owner !== iframe) {
      iframe.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), ORIGIN);
    }
  });
}
