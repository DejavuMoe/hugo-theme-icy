/**
 * Opening a page. Whatever the reader touched on the last page
 * (page-leave.js) moves to its place on this one; view-transitions.css times
 * the rest of the page around it, by the transition's types. When nothing
 * matches, the pages cross-fade.
 */
import { duration, edges, token } from "./motion.js";
import { KEY } from "./motion-kit.js";
import { around, boxOf, lineStarts, linkWords, name, onScreen, opening, pathOf, reduced, titleWords, wrap } from "./page-words.js";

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
      // Storage blocked: nothing to carry over.
    }
    if (!transition) return;
    yieldToInput(transition);
    if (reduced()) return;

    const undo = [];
    opening.settle = () => {
      for (const restore of undo.splice(0)) restore();
    };
    const moves = [stretchNavBar]; // run once the pseudo-elements exist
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
      .catch(() => {}); // skipped: the page is simply there
    transition.finished.finally(opening.settle);
  });
}

/**
 * Stop the browser's own animation of a group, so its style reads as where it
 * ends. Returns where that animation started: its first keyframe.
 */
function release(id) {
  const run = document.getAnimations().find(({ effect }) => effect?.pseudoElement === group(id));
  const [first] = run?.effect.getKeyframes() ?? [];
  run?.cancel();
  return first;
}

/**
 * Move a group from box a to box b. Pseudo-elements count from the snapshot's
 * origin, not the window's; the group itself, drawn at the box `at`, gives
 * the difference.
 */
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

/** The words become this page's title, or the title goes back to its row. */
function carryWords(state, transition, undo, moves) {
  let words = null;
  if (state.back) {
    for (const link of document.querySelectorAll("main a[href]")) {
      if (words || pathOf(link.href) !== state.from || !onScreen(boxOf(link))) continue;
      const found = linkWords(link);
      if (found.text === state.text) words = found;
    }
  } else {
    words = titleWords();
  }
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
      // The span's proportions at the old size, centred on the old line.
      const half = ((end[3] - end[1]) * (line[2] - line[0])) / (end[2] - end[0]) / 2;
      const middle = (line[1] + line[3]) / 2;
      move(`title-${i + 1}`, [line[0], middle - half, line[2], middle + half], end, end, options);
    });
  });
}

/** The header's search button opens into the field, and the field folds back into it. */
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

/** The accent bar under the current link stretches on its way (wide header). */
function stretchNavBar({ duration: ms }) {
  const first = release("nav-current"); // the old bar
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

/**
 * While a transition runs, the page under its snapshots takes no input. A
 * press ends it at once, and the click goes to what is really there.
 */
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
