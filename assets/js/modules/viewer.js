import { claim } from "./content-ready.js";
import { LIVE_PHOTO_STOP as LIVE_STOP } from "./events.js";
import { isRTL } from "./dom.js";
import { whenMotion } from "./motion-kit.js";

function collectItems(activeLink) {
  return [...document.querySelectorAll("a[data-viewer]")]
    .filter((link) => link === activeLink || link.checkVisibility?.() !== false)
    .map((link) => {
      const figure = link.closest("figure");
      const thumb = link.querySelector("img");
      return {
        link,
        thumb,
        href: link.href,
        alt: thumb?.alt ?? "",
        caption: figure?.querySelector(":scope > figcaption")?.textContent.trim() ?? "",
        width: Number(link.dataset.width) || 0,
        height: Number(link.dataset.height) || 0,
        video: link.dataset.liveVideo ?? "",
      };
    });
}

export function initViewer() {
  const [dialog] = claim(document, "[data-viewer-dialog]", "viewer");
  if (!dialog) return;

  const image = dialog.querySelector(".viewer-image");
  const caption = dialog.querySelector(".viewer-caption");
  const counter = dialog.querySelector(".viewer-counter");
  const errorBox = dialog.querySelector("[data-viewer-error]");
  const directLink = dialog.querySelector("[data-viewer-direct]");
  const live = dialog.querySelector("[data-viewer-live]");
  const liveFrame = live?.querySelector(".live-photo-frame");
  const liveStill = live?.querySelector(".live-photo-still img");
  const liveVideo = live?.querySelector(".live-photo-video");

  const stopLive = () => live?.dispatchEvent(new CustomEvent(LIVE_STOP));

  const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.05;
  const syncZoom = () => dialog.toggleAttribute("data-zoomed", isZoomed());
  window.visualViewport?.addEventListener("resize", syncZoom);

  const setLiveSize = (width, height) => {
    if (!width || !height) return;
    live.style.setProperty("--ratio", String(width / height));
    live.style.setProperty("--natural-width", `${width}px`);
  };
  liveStill?.addEventListener("load", () => setLiveSize(liveStill.naturalWidth, liveStill.naturalHeight));

  let items = [];
  let index = 0;
  let showToken = 0;
  let motion = null;

  const wrapped = (i) => (i + items.length) % items.length;
  const isLive = (item) => Boolean(item?.video && live);

  const preload = (i) => {
    const item = items[wrapped(i)];
    if (item && !item.preloaded) {
      new Image().src = item.href;
      item.preloaded = true;
    }
  };

  const show = (i) => {
    index = wrapped(i);
    const token = ++showToken;
    const item = items[index];
    stopLive();
    delete dialog.dataset.state;
    if (errorBox) errorBox.hidden = true;
    image.hidden = isLive(item);
    if (live) live.hidden = !isLive(item);
    caption.textContent = item.caption;
    caption.hidden = !item.caption;
    counter.textContent = `${index + 1} / ${items.length}`;
    motion?.reserve(null);
    if (isLive(item)) {
      live.style.removeProperty("--ratio");
      live.style.removeProperty("--natural-width");
      setLiveSize(item.width, item.height);
      motion?.reserve(item);
      liveStill.src = item.href;
      liveStill.alt = item.alt;
      if (liveStill.complete) setLiveSize(liveStill.naturalWidth, liveStill.naturalHeight);
      if (liveVideo.getAttribute("src") !== item.video) liveVideo.src = item.video;
    } else {
      if (item.width && item.height) {
        image.width = item.width;
        image.height = item.height;
      } else {
        image.removeAttribute("width");
        image.removeAttribute("height");
      }
      const sameSrc = image.getAttribute("src") === item.href && image.complete && image.naturalWidth > 0;
      image.src = item.href;
      image.alt = item.alt;
      if (!sameSrc) {
        if (!motion?.reserve(item)) dialog.dataset.state = "loading";
        const finish = (ok) => {
          if (token !== showToken) return;
          motion?.reserve(null);
          if (ok) {
            delete dialog.dataset.state;
          } else {
            dialog.dataset.state = "error";
            image.hidden = true;
            if (directLink) directLink.href = item.href;
            if (errorBox) errorBox.hidden = false;
          }
        };
        if (typeof image.decode === "function") {
          image.decode().then(() => finish(true), () => finish(image.complete && image.naturalWidth > 0));
        } else {
          image.addEventListener("load", () => finish(true), { once: true });
          image.addEventListener("error", () => finish(false), { once: true });
        }
      }
    }
    if (items.length > 1) {
      preload(index + 1);
      preload(index - 1);
    }
  };

  const toward = (side) => index + (isRTL(dialog) ? -side : side);

  whenMotion(({ createMotion }) => {
    motion = createMotion({
      dialog,
      image,
      liveFrame,
      surface: () => (isLive(items[index]) ? liveFrame : image),
      current: () => items[index],
      neighbour: (side) => (items.length > 1 ? items[wrapped(toward(side))] : null),
      turn: (side) => show(toward(side)),
      mayDrag: () => {
        syncZoom();
        return !isZoomed();
      },
    });
  });

  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("a[data-viewer]");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    link.closest("[data-live-photo]")?.dispatchEvent(new CustomEvent(LIVE_STOP));
    const start = () => {
      items = collectItems(link);
      dialog.toggleAttribute("data-single", items.length < 2);
      syncZoom();
      show(Math.max(0, items.findIndex((item) => item.link === link)));
      dialog.showModal();
    };
    if (motion) motion.open(link, event.detail === 0, start);
    else start();
  });

  const go = (i, keyboard) => {
    if (i === index) return;
    const change = () => show(i);
    if (motion) motion.step(toward(1) > index === i > index ? 1 : -1, keyboard, change);
    else change();
  };
  dialog.querySelector("[data-viewer-prev]")?.addEventListener("click", (event) => go(index - 1, event.detail === 0));
  dialog.querySelector("[data-viewer-next]")?.addEventListener("click", (event) => go(index + 1, event.detail === 0));

  dialog.addEventListener("keydown", (event) => {
    const actions = {
      ArrowLeft: () => go(toward(-1), true),
      ArrowRight: () => go(toward(1), true),
      Home: () => go(0, true),
      End: () => go(items.length - 1, true),
    };
    const action = actions[event.key];
    if (action && items.length > 1) {
      event.preventDefault();
      action();
    }
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === live || event.target.classList.contains("viewer-stage")) dialog.close();
  });

  dialog.addEventListener("close", stopLive);
}
