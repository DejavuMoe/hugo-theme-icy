import { duration, edges, token } from "./motion.js";
import { KEY } from "./motion-kit.js";
import { around, boxOf, findMainLink, lineStarts, name, opening, reduced, titleWords, wrap } from "./page-words.js";

const root = document.documentElement;
const group = (id) => `::view-transition-group(${id})`;
const animate = (id, frames, options) => root.animate(frames, { ...options, pseudoElement: group(id) });

export function initPageReveal() {
  window.addEventListener("pagereveal", ({ viewTransition: transition }) => {
    let state = null;
    try {
      state = JSON.parse(sessionStorage.getItem(KEY));
      sessionStorage.removeItem(KEY);
    } catch {
    }
    if (!transition) return;
    yieldToInput(transition);
    if (reduced()) return;

    const undo = [];
    opening.settle = () => {
      for (const restore of undo.splice(0)) restore();
    };
    const moves = [stretchNavBar];
    if (state?.to === location.pathname) {
      if (state.menu) transition.types.add("menu");
      if (state.keyboard) transition.types.add("keyboard");
      if (state.text) carryWords(state, transition, undo, moves);
      if (state.icon) carrySearch(state, transition, undo, moves);
    }
    transition.ready
      .then(() => {
        const options = { duration: duration("--duration-page"), easing: token("--ease-out"), fill: "both" };
        for (const move of moves) move(options);
      })
      .catch(() => {});
    transition.finished.finally(opening.settle);
  });
}

function release(id) {
  const run = document.getAnimations().find(({ effect }) => effect?.pseudoElement === group(id));
  const [first] = run?.effect.getKeyframes() ?? [];
  run?.cancel();
  return first;
}

function move(id, a, b, at, options, [first, ...rest] = [{}, {}]) {
  release(id);
  const own = new DOMMatrix(getComputedStyle(root, group(id)).transform);
  const place = (box) => ({
    transform: `translate(${box[0] - at[0] + own.e}px, ${box[1] - at[1] + own.f}px)`,
    width: `${box[2] - box[0]}px`,
    height: `${box[3] - box[1]}px`,
  });
  const last = rest.pop();
  animate(id, [{ ...place(a), ...first }, ...rest, { ...place(b), ...last }], options);
}

function carryWords(state, transition, undo, moves) {
  const words = state.back ? (findMainLink(state.from, state.text)?.words ?? null) : titleWords();
  if (words?.text !== state.text) return;
  const wrapped = wrap(words, [...lineStarts(words.boxes), ...lineStarts(state.boxes)]);
  if (!wrapped) return;
  undo.push(wrapped.undo);
  transition.types.add("title");
  if (wrapped.pieces.length === 1 && state.lines === 1) transition.types.add("one-line");
  moves.push((options) => {
    wrapped.pieces.forEach(({ from, to, span }, i) => {
      const line = around(state.boxes, from, to);
      if (!line) return;
      const end = boxOf(span);
      const half = ((end[3] - end[1]) * (line[2] - line[0])) / (end[2] - end[0]) / 2;
      const middle = (line[1] + line[3]) / 2;
      move(`title-${i + 1}`, [line[0], middle - half, line[2], middle + half], end, end, options);
    });
  });
}

function carrySearch(state, transition, undo, moves) {
  const field = document.querySelector("[data-search] .search-field");
  const button = document.querySelector(".header-actions a:not(.lang-switch)");
  const round = (box) => `${(box[3] - box[1]) / 2}px`;
  if (state.button && field) {
    const icon = field.firstElementChild;
    undo.push(name(field, "search-field"), name(icon, "search-icon"));
    moves.push((options) => {
      const [end, glyph] = [boxOf(field), boxOf(icon)];
      move("search-field", state.button, end, end, options, [{ borderRadius: round(state.button) }, {}]);
      move("search-icon", state.icon, glyph, glyph, options);
    });
  } else if (state.field && button) {
    moves.push((options) => {
      const [end, glyph] = [boxOf(button), boxOf(button.firstElementChild)];
      move("search-field", state.field, end, state.field, options, [{}, { opacity: 1, offset: 0.5 }, { opacity: 0, borderRadius: round(end) }]);
      move("search-icon", state.icon, glyph, state.icon, options);
    });
  } else return;
  transition.types.add("search");
}

function stretchNavBar({ duration: ms }) {
  const first = release("nav-current");
  if (!first?.transform || !first.width) return;
  const css = getComputedStyle(root, group("nav-current"));
  const [from, to] = [first, css].map(({ transform, width }) => {
    const { e, f } = new DOMMatrix(transform);
    return { bar: [e, e + Number.parseFloat(width)], y: f };
  });
  animate("nav-current", edges(from.bar, to.bar).map(([start, end]) => ({
    transform: `translate(${start}px, ${to.y}px)`,
    width: `${end - start}px`,
  })), { duration: ms });
}

function yieldToInput(transition) {
  const forward = (click) => {
    const el = click.target === root && document.elementFromPoint(click.clientX, click.clientY);
    if (!el || el === root) return;
    click.stopImmediatePropagation();
    el.closest("input")?.focus();
    el.dispatchEvent(new MouseEvent("click", click));
  };
  const once = { capture: true, once: true };
  const press = () => {
    transition.skipTransition();
    window.addEventListener("click", forward, once);
  };
  window.addEventListener("pointerdown", press, once);
  transition.finished.finally(() => window.removeEventListener("pointerdown", press, once));
}
