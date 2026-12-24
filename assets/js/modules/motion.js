/**
 * Continuity helpers: one thing moves from where it was to where it goes,
 * instead of one state replacing another. Every helper starts from what is on
 * screen right now, a running animation included, so a new action takes over
 * at once and nothing waits for an animation to end.
 */
import { prefersReducedMotion } from "./dom.js";

/** A token of tokens.css as it is on this window size. */
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A duration token in ms ("450ms", or ".45s" once minified); shorter from the keyboard. */
export function duration(name, keyboard = false) {
  const value = token(name);
  const ms = Number.parseFloat(value) * (value.endsWith("ms") ? 1 : 1000) || 0;
  return keyboard ? ms * 0.6 : ms;
}

/** The short cross-fade that stands in for movement with reduced motion. */
export const FADE_MS = 150;

const px = (value) => Number.parseFloat(value) || 0;

// ---- One marker travels (tabs pill, contents rail) ----

const STEPS = 24;

/** Where a host's ::before (the marker) is drawn right now, in the window. */
export function markerBox(host) {
  const box = host.getBoundingClientRect();
  const css = getComputedStyle(host, "::before");
  const shift = css.translate === "none" ? [0, 0] : css.translate.split(" ").map(px);
  const x = shift[0];
  const y = shift[1] ?? 0;
  return {
    left: box.left + px(css.left) + x,
    right: box.right - px(css.right) + x,
    top: box.top + px(css.top) + y,
    bottom: box.bottom - px(css.bottom) + y,
  };
}

/**
 * Edge positions along the way: the leading edge leaves first, the trailing
 * one follows, so the marker stretches and settles. a and b are [start, end].
 */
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

const travelling = new WeakMap(); // host -> its marker's running trip

/**
 * The host's ::before arrives from `from` (a markerBox() of its last place).
 * axis: "x" or "y"; squash: how much it flattens across the axis on the way.
 */
export function travel(from, host, { axis, ms, squash = 0 }) {
  travelling.get(host)?.cancel();
  const box = host.getBoundingClientRect();
  const to = markerBox(host);
  const [start, end] = axis === "x" ? ["left", "right"] : ["top", "bottom"];
  const drift = axis === "x" ? from.top - to.top : from.left - to.left;
  const frames = edges([from[start], from[end]], [to[start], to[end]]).map(([s, e, p]) => {
    const rest = drift * (1 - p) ** 3;
    const flat = 1 - squash * Math.sin(Math.PI * p);
    return {
      [start]: `${s - box[start]}px`,
      [end]: `${box[end] - e}px`,
      translate: axis === "x" ? `0px ${rest}px` : `${rest}px 0px`,
      scale: axis === "x" ? `1 ${flat}` : `${flat} 1`,
    };
  });
  const trip = host.animate(frames, { duration: ms, pseudoElement: "::before" });
  travelling.set(host, trip);
  return trip;
}

/**
 * Run `change`, which moves the marker of a scrolling list (the contents rail)
 * from one link to another, and let the marker run there.
 */
export function slideMarker(list, last, next, change) {
  const from = last && next && list.checkVisibility() && !prefersReducedMotion() ? markerBox(last) : null;
  const scrolled = list?.scrollTop;
  change();
  if (!from) return;
  from.top += scrolled - list.scrollTop;
  from.bottom += scrolled - list.scrollTop;
  travel(from, next, { axis: "y", ms: duration("--duration-panel") });
}

// ---- A card changes height and the page below follows ----

const CARD = ".tabs, .details";
const sliding = new WeakMap(); // element -> its running slide
const resizing = new WeakMap(); // card -> its running frame

/** Elements laid out after `card`, up to the page's own blocks. */
function following(card) {
  const found = [];
  for (let node = card; node && node !== document.body; node = node.parentElement) {
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
      if (!next.getClientRects().length) continue;
      if (!/^(fixed|sticky|absolute)$/.test(getComputedStyle(next).position)) found.push(next);
    }
  }
  return found;
}

// The frame a card shows: its own box, plus what a running resize still adds.
const shownHeight = (card) =>
  card.getBoundingClientRect().height - (resizing.has(card) ? px(getComputedStyle(card, "::after").bottom) + 1 : 0);

/**
 * Run `change`, which gives one or more bordered cards (first to last in the
 * page) a new height. The layout changes at once; what is seen catches up:
 * each card's frame (.is-resizing in utilities.css) and `content` open or
 * close, and everything below slides to its place with transforms.
 */
export function settle(cards, change, { ms, content }) {
  const sorted = [...cards].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const frames = new Set(sorted);
  for (const card of sorted) {
    for (let outer = card.parentElement?.closest(CARD); outer; outer = outer.parentElement?.closest(CARD)) frames.add(outer);
  }
  const movers = new Set(following(sorted[0]));
  const before = new Map([...movers].map((el) => [el, el.getBoundingClientRect()]));
  const heights = new Map([...frames].map((card) => [card, shownHeight(card)]));

  for (const el of movers) sliding.get(el)?.cancel();
  for (const card of frames) resizing.get(card)?.cancel();
  change();

  const easing = token("--ease-out");
  const after = new Map([...movers].map((el) => [el, el.getBoundingClientRect()]));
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
    // Growing: what is not framed yet stays hidden.
    if (extra < 0 && content?.closest(CARD) === card) {
      content.animate({ clipPath: [`inset(0 -1rem ${-extra}px)`, "inset(0 -1rem 0)"] }, { duration: ms, easing });
    }
  }
}

/**
 * Let content that has just left its card fade out where it was, clipped to
 * the frame that closes over it by `by` px. end() then puts the content back
 * in order; the returned function does so at once.
 */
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
