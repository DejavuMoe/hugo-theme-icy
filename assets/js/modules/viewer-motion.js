import { prefersReducedMotion } from "./dom.js";
import { FADE_MS, duration, token } from "./motion.js";

const REST = { transform: "none", clipPath: "inset(0px round 4px)", opacity: 1 };
const SWIPE = 48;
const DISMISS = 110;
const SHRINK = 0.18;
const COAST_MS = 120;

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function createMotion({ dialog, image, liveFrame, surface, current, neighbour, turn, mayDrag }) {
  const stage = dialog.querySelector(".viewer-stage");
  const chrome = dialog.querySelectorAll(".viewer-caption, .viewer-counter, .viewer-button");
  let run = null;
  let dragEl = null;
  let away = null;
  let ghost = null;
  let press = null;
  let quick = false;
  let speed = 0;
  let late = null;
  let scrolled = 0;

  const time = (name = "--duration-page") => duration(name, quick);
  const act = (keyboard) => {
    quick = keyboard;
    dialog.style.setProperty("--viewer-time", `${time()}ms`);
  };
  const pace = (distance) => clamp((4.5 * distance) / speed || Infinity, 180, time());

  const conceal = (thumb) => {
    if (away) away.style.visibility = "";
    away = thumb;
    if (away) away.style.visibility = "hidden";
  };

  const clearDrag = () => {
    if (!dragEl) return;
    dragEl.style.transform = "";
    dragEl.style.clipPath = "";
    dragEl.style.zIndex = "";
    dragEl = null;
  };

  const lift = () => {
    const { transform, clipPath, opacity } = getComputedStyle(surface());
    run?.cancel();
    run = null;
    clearDrag();
    return { transform, clipPath: clipPath === "none" ? REST.clipPath : clipPath, opacity };
  };

  const play = (frames, ms, then) => {
    run?.cancel();
    clearDrag();
    const mine = surface().animate(frames.map((frame) => ({ zIndex: 1, ...frame })), { duration: ms, easing: token("--ease-out"), fill: "both" });
    run = mine;
    mine.onfinish = () => {
      if (then && run === mine) then();
    };
  };
  const rest = () => {
    lift();
    conceal(null);
  };

  const poseAt = (box, home, radius = 0) => {
    const scale = Math.max(box.width / home.width, box.height / home.height);
    const x = Math.max(0, (home.width - box.width / scale) / 2);
    const y = Math.max(0, (home.height - box.height / scale) / 2);
    const dx = box.left + box.width / 2 - home.left - home.width / 2;
    const dy = box.top + box.height / 2 - home.top - home.height / 2;
    return {
      transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
      clipPath: `inset(${y}px ${x}px round ${radius / scale}px)`,
      opacity: 1,
    };
  };
  const drift = () => { stage.style.translate = `0 ${scrolled - scrollY}px`; };

  const radiusOf = (thumb) => Number.parseFloat(getComputedStyle(thumb.closest(".media-frame") ?? thumb).borderTopLeftRadius) || 0;

  const fit = ({ thumb, href, width, height }) => {
    if (!width && thumb?.currentSrc === href) [width, height] = [thumb.naturalWidth, thumb.naturalHeight];
    if (!width || !height) return null;
    const css = getComputedStyle(stage);
    const [top, left, right, room] = [css.paddingTop, css.paddingLeft, css.paddingRight, css.gridTemplateRows].map(Number.parseFloat);
    const scale = Math.min(1, (stage.clientWidth - left - right) / width, room / height);
    const size = { width: width * scale, height: height * scale };
    return { ...size, left: (stage.clientWidth - size.width) / 2, top: top + (room - size.height) / 2 };
  };

  const drop = () => {
    ghost?.remove();
    ghost = null;
  };
  const place = (src, box, background = "") => {
    drop();
    ghost = new Image();
    ghost.className = "viewer-ghost";
    ghost.alt = "";
    ghost.decoding = "sync";
    ghost.src = src;
    ghost.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;background:${background}`;
    stage.append(ghost);
  };

  const fadeChrome = (shown) => {
    for (const el of chrome) {
      const { opacity } = getComputedStyle(el);
      for (const old of el.getAnimations()) if (old.id === "chrome") old.cancel();
      if (prefersReducedMotion()) continue;
      el.animate(
        { opacity: shown ? [0, 1] : [opacity, 0] },
        { id: "chrome", ...(shown ? { duration: time() * 0.5, delay: time() * 0.5, fill: "backwards" } : { duration: time() * 0.3, fill: "forwards" }) },
      );
    }
  };

  const pass = (side, change, { distance, ms }) => {
    const here = surface();
    const shown = here === image ? image : here.querySelector("img");
    const coming = ghost?.dataset.side ? ghost.getBoundingClientRect() : null;
    const { opacity } = getComputedStyle(here);
    place(shown.currentSrc || shown.src, here.getBoundingClientRect(), here === image ? image.style.background : "");
    lift();
    change();
    const swipe = distance > 96;
    const leaving = ghost;
    leaving.animate(
      { transform: `translateX(${-side * distance}px)`, opacity: swipe ? [1, 1] : [opacity, 0] },
      { duration: swipe ? ms : ms * 0.4, easing: token("--ease-out"), fill: "forwards" },
    ).onfinish = () => {
      if (ghost === leaving) drop();
    };
    const start = coming ? poseAt(coming, surface().getBoundingClientRect(), 4) : { ...REST, transform: `translateX(${side * distance}px)`, opacity: swipe ? 1 : 0 };
    play([start, REST], ms, rest);
  };

  dialog.addEventListener("click", (event) => act(event.detail === 0), { capture: true });
  dialog.addEventListener("cancel", () => act(true));
  dialog.addEventListener("close", () => {
    const thumb = current()?.thumb;
    const ms = speed ? 0 : time();
    press = null;
    drop();
    dialog.removeAttribute("data-dragging");
    dialog.style.removeProperty("--viewer-dim");
    if (prefersReducedMotion()) return;
    fadeChrome(false);
    const from = lift();
    const home = surface().getBoundingClientRect();
    const box = thumb?.checkVisibility() ? thumb.getBoundingClientRect() : null;
    const seen = home.width && box?.width && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
    if (!seen) {
      conceal(null);
      play([from, { ...from, opacity: 0 }], time() * 0.5);
      return;
    }
    conceal(thumb);
    scrolled = scrollY;
    window.addEventListener("scroll", drift, { passive: true });
    const to = poseAt(box, home, radiusOf(thumb));
    const now = new DOMMatrix(from.transform);
    const end = new DOMMatrix(to.transform);
    play([from, to], ms || pace(Math.hypot(end.e - now.e, end.f - now.f)), () => conceal(null));
    speed = 0;
  });

  const step = (side, change) => {
    if (prefersReducedMotion()) {
      rest();
      change();
      surface().animate({ opacity: [0, 1] }, FADE_MS);
    } else {
      pass(side, change, { distance: 96, ms: time("--duration-panel") });
    }
  };

  const release = (event) => {
    if (!press || (event && event.pointerId !== press.id)) return;
    const { mode, x, y, vx, vy } = press;
    press = null;
    dialog.removeAttribute("data-dragging");
    if (!mode) return;
    dialog.style.removeProperty("--viewer-dim");
    act(false);
    const done = event?.type === "pointerup";
    const side = x < 0 ? 1 : -1;
    if (done && mode === "x" && -side * (x + vx * COAST_MS) > SWIPE) {
      if (prefersReducedMotion()) return step(side, () => turn(side));
      speed = Math.abs(vx);
      pass(side, () => turn(side), { distance: innerWidth, ms: pace(innerWidth - Math.abs(x)) });
      speed = 0;
    } else if (done && mode === "y" && y + vy * COAST_MS > DISMISS) {
      speed = Math.max(0.01, vy);
      dialog.close();
    } else if (!prefersReducedMotion()) {
      const next = ghost;
      const back = { duration: 260, easing: token("--ease-out"), fill: "forwards" };
      next?.animate({ transform: `translateX(${side * innerWidth}px)` }, back);
      play([lift(), REST], back.duration, () => {
        rest();
        if (ghost === next) drop();
      });
    }
  };

  const peek = (x) => {
    const side = x < 0 ? 1 : -1;
    if (ghost?.dataset.side !== String(side)) {
      const item = neighbour(side);
      const box = fit(item);
      if (!box) return drop();
      place(item.href, box);
      ghost.dataset.side = side;
    }
    ghost.style.transform = `translateX(${x + side * innerWidth}px)`;
  };

  const grab = (event) => {
    if (event.pointerType === "mouse") return;
    if (!event.isPrimary || !mayDrag()) return release();
    press = { id: event.pointerId, startX: event.clientX, startY: event.clientY, at: event.timeStamp, x: 0, y: 0, vx: 0, vy: 0 };
  };

  const follow = (event) => {
    if (!press || event.pointerId !== press.id) return;
    const x = event.clientX - press.startX;
    const y = event.clientY - press.startY;
    const still = prefersReducedMotion();
    if (!press.mode) {
      if (Math.hypot(x, y) < 8) return;
      const sideways = Math.abs(x) > Math.abs(y);
      if (sideways ? !neighbour(1) : y < 0) {
        press = null;
        return;
      }
      const el = surface();
      const box = el.getBoundingClientRect();
      press.mode = sideways ? "x" : "y";
      press.grip = [press.startX - box.left - box.width / 2, press.startY - box.top - box.height / 2];
      press.from = lift();
      conceal(sideways || still ? null : current().thumb);
      el.setPointerCapture(press.id);
      if (!still) dialog.setAttribute("data-dragging", "");
    }
    const { mode, from, grip } = press;
    const elapsed = Math.max(1, event.timeStamp - press.at);
    press.vx = 0.7 * ((x - press.x) / elapsed) + 0.3 * press.vx;
    press.vy = 0.7 * ((y - press.y) / elapsed) + 0.3 * press.vy;
    Object.assign(press, { x, y, at: event.timeStamp });
    if (still) return;

    const down = mode === "y" ? clamp(y / (innerHeight * 0.5), 0, 1) : 0;
    const less = SHRINK * down;
    const { a, e, f } = new DOMMatrix(from.transform);
    const shift = [e + x + grip[0] * less, f + (mode === "y" ? y : 0) + grip[1] * less];
    const el = surface();
    dragEl = el;
    el.style.zIndex = "1";
    if (from.clipPath !== REST.clipPath) el.style.clipPath = from.clipPath;
    el.style.transform = `translate(${shift[0]}px, ${shift[1]}px) scale(${a * (1 - less)})`;
    if (mode === "y") dialog.style.setProperty("--viewer-dim", 1 - 0.7 * down);
    else peek(x);
  };

  for (const el of [image, liveFrame]) {
    el?.addEventListener("pointerdown", grab);
    el?.addEventListener("pointermove", follow);
    el?.addEventListener("pointerup", release);
    el?.addEventListener("pointercancel", release);
  }

  const reserve = (item) => {
    image.style.cssText = "";
    late = item && !dialog.open ? item : null;
    if (late) return true;
    const el = item && surface();
    const box = item?.thumb?.naturalWidth && fit(item);
    if (!box) return false;
    el.style.background = `url(${JSON.stringify(item.thumb.currentSrc)}) 50% / 100% 100% no-repeat`;
    if (el === image) Object.assign(image.style, { width: `${box.width}px`, height: `${box.height}px` });
    return true;
  };

  return {
    reserve,

    open(link, keyboard, start) {
      act(keyboard);
      speed = 0;
      const thumb = link.querySelector("img");
      const box = (thumb && away === thumb ? surface() : thumb)?.getBoundingClientRect();
      rest();
      window.removeEventListener("scroll", drift);
      stage.style.translate = "";
      start();
      if (late && !reserve(late) && surface() === image) dialog.dataset.state = "loading";
      fadeChrome(true);
      if (prefersReducedMotion()) return;
      const home = surface().getBoundingClientRect();
      if (!thumb?.naturalWidth || !box.width || !home.width) {
        play([{ opacity: 0 }, { opacity: 1 }], FADE_MS, rest);
        return;
      }
      conceal(thumb);
      play([poseAt(box, home, radiusOf(thumb)), REST], time(), rest);
    },

    step(side, keyboard, change) {
      act(keyboard);
      step(side, change);
    },
  };
}
