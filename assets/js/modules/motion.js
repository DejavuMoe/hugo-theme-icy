import { prefersReducedMotion } from "./dom.js";

export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function duration(name, keyboard = false) {
  const value = token(name);
  const ms = Number.parseFloat(value) * (value.endsWith("ms") ? 1 : 1000) || 0;
  return keyboard ? ms * 0.6 : ms;
}

export const FADE_MS = 150;

const px = (value) => Number.parseFloat(value) || 0;

const STEPS = 24;

export function markerBox(host) {
  const box = host.getBoundingClientRect();
  const css = getComputedStyle(host, "::before");
  const shift = css.translate === "none" ? [0, 0] : css.translate.split(" ").map(px);
  const stretch = css.scale === "none" ? [1, 1] : css.scale.split(" ").map(Number);
  const x = shift[0];
  const y = shift[1] ?? 0;
  const sx = stretch[0] || 1;
  const sy = stretch[1] ?? sx;
  const left = box.left + px(css.left);
  const right = box.right - px(css.right);
  const top = box.top + px(css.top);
  const bottom = box.bottom - px(css.bottom);
  const cx = (left + right) / 2 + x;
  const cy = (top + bottom) / 2 + y;
  const hw = ((right - left) * sx) / 2;
  const hh = ((bottom - top) * sy) / 2;
  return { left: cx - hw, right: cx + hw, top: cy - hh, bottom: cy + hh };
}

export function edges(a, b) {
  const forward = b[0] + b[1] > a[0] + a[1];
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const p = i / STEPS;
    const lead = 1 - (1 - p) ** 3;
    const trail = 1 - (1 - p ** 1.4) ** 2;
    return [
      a[0] + (b[0] - a[0]) * (forward ? trail : lead),
      a[1] + (b[1] - a[1]) * (forward ? lead : trail),
      p,
    ];
  });
}

const travelling = new WeakMap();

export function travel(from, host, { axis, ms, squash = 0 }) {
  travelling.get(host)?.cancel();
  const to = markerBox(host);
  const [start, end] = axis === "x" ? ["left", "right"] : ["top", "bottom"];
  const toCenter = (to[start] + to[end]) / 2;
  const toSpan = to[end] - to[start];
  const drift = axis === "x" ? from.top - to.top : from.left - to.left;
  const frames = edges([from[start], from[end]], [to[start], to[end]]).map(([s, e, p]) => {
    const shift = (s + e) / 2 - toCenter;
    const stretch = toSpan > 0 ? Math.max(0.05, (e - s) / toSpan) : 1;
    const rest = drift * (1 - p) ** 3;
    const flat = 1 - squash * Math.sin(Math.PI * p);
    return {
      translate: axis === "x" ? `${shift}px ${rest}px` : `${rest}px ${shift}px`,
      scale: axis === "x" ? `${stretch} ${flat}` : `${flat} ${stretch}`,
    };
  });
  const trip = host.animate(frames, { duration: ms, pseudoElement: "::before" });
  travelling.set(host, trip);
  return trip;
}

export function slideMarker(list, last, next, change) {
  const from = last && next && list.checkVisibility() && !prefersReducedMotion() ? markerBox(last) : null;
  const scrolled = list?.scrollTop;
  change();
  if (!from) return;
  from.top += scrolled - list.scrollTop;
  from.bottom += scrolled - list.scrollTop;
  travel(from, next, { axis: "y", ms: duration("--duration-panel") });
}

const CARD = ".tabs, .details";
const sliding = new WeakMap();
const resizing = new WeakMap();

function following(card, limit) {
  const before = new Map();
  for (let node = card; node && node !== document.body; node = node.parentElement) {
    const parentDisplay = node.parentElement ? getComputedStyle(node.parentElement).display : "";
    const blockFlow = !parentDisplay.includes("grid") && !parentDisplay.includes("flex");
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
      if (!next.getClientRects().length) continue;
      if (/^(fixed|sticky|absolute)$/.test(getComputedStyle(next).position)) continue;
      const box = next.getBoundingClientRect();
      if (box.top > limit) {
        if (blockFlow) break;
        continue;
      }
      if (box.bottom > -200) before.set(next, box);
    }
  }
  return before;
}

const shownHeight = (card) =>
  card.getBoundingClientRect().height - (resizing.has(card) ? px(getComputedStyle(card, "::after").bottom) + 1 : 0);

export function settle(cards, change, { ms, content }) {
  const sorted = [...cards].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const frames = new Set(sorted);
  for (const card of sorted) {
    for (let outer = card.parentElement?.closest(CARD); outer; outer = outer.parentElement?.closest(CARD)) frames.add(outer);
  }
  const heights = new Map([...frames].map((card) => [card, shownHeight(card)]));
  const maxShift = [...heights.values()].reduce((sum, h) => sum + h, 0);
  const before = following(sorted[0], innerHeight + maxShift + 200);
  const movers = [...before.keys()];

  for (const el of movers) sliding.get(el)?.cancel();
  for (const card of frames) resizing.get(card)?.cancel();
  change();

  const easing = token("--ease-out");
  const after = new Map(movers.map((el) => [el, el.getBoundingClientRect()]));
  const inner = new Map([...frames].map((card) => [card, card.getBoundingClientRect().height]));
  const seen = (box) => box.bottom > 0 && box.top < innerHeight;

  for (const [el, last] of after) {
    const first = before.get(el);
    const dy = first.top - last.top;
    if (Math.abs(dy) < 0.5 || !(seen(first) || seen(last))) continue;
    const run = el.animate({ translate: [`0 ${dy}px`, "0 0"] }, { duration: ms, easing });
    sliding.set(el, run);
    run.onfinish = run.oncancel = () => {
      if (sliding.get(el) === run) sliding.delete(el);
    };
  }
  for (const [card, height] of inner) {
    const extra = heights.get(card) - height;
    if (Math.abs(extra) < 0.5) continue;
    card.classList.add("is-resizing");
    const run = card.animate({ bottom: [`${-1 - extra}px`, "-1px"] }, { duration: ms, easing, pseudoElement: "::after" });
    resizing.set(card, run);
    run.onfinish = run.oncancel = () => {
      if (resizing.get(card) !== run) return;
      resizing.delete(card);
      card.classList.remove("is-resizing");
    };
    if (extra < 0 && content?.closest(CARD) === card) {
      content.animate({ clipPath: [`inset(0 -1rem ${-extra}px)`, "inset(0 -1rem 0)"] }, { duration: ms, easing });
    }
  }
}

export function fadeAway(content, { ms, by, end }) {
  const { opacity } = getComputedStyle(content);
  const stop = () => {
    for (const run of content.getAnimations()) run.cancel();
  };
  stop();
  content.animate({ clipPath: ["inset(0 -1rem 0)", `inset(0 -1rem ${Math.max(0, by)}px)`] }, { duration: ms, easing: token("--ease-out") });
  let there = true;
  const clear = () => {
    if (!there) return;
    there = false;
    stop();
    end();
  };
  content.animate({ opacity: [opacity, 0] }, { duration: ms * 0.3, fill: "forwards" }).onfinish = clear;
  return clear;
}
