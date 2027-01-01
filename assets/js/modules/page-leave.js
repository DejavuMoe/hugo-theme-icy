import { KEY } from "./motion-kit.js";
import { boxOf, findMainLink, lineStarts, linkWords, name, onScreen, opening, pathOf, reduced, rememberLink, titleWords, wrap } from "./page-words.js";

export function initPageLeave() {
  let clicked = null;
  let keyboard = false;
  let undo = [];

  document.addEventListener("click", (event) => {
    clicked = event.target.closest?.("a[href]");
    keyboard = event.detail === 0;
  }, { capture: true });

  window.addEventListener("pageswap", ({ viewTransition, activation }) => {
    opening.settle();
    if (!viewTransition || !activation || reduced()) return;
    const to = pathOf(activation.entry.url);
    if (to === location.pathname) return;
    const traverse = activation.navigationType === "traverse";
    const back = traverse && activation.entry.index < activation.from.index;
    const nav = document.querySelector(".site-nav:popover-open");
    const leadsThere = (a) => a && pathOf(a.href) === to;
    let link = null;
    if (!traverse) {
      link = leadsThere(clicked) ? clicked : null;
      if (link) {
        const matches = [...document.querySelectorAll("main a[href]")].filter(leadsThere);
        rememberLink(location.pathname, to, matches.indexOf(link));
      }
    } else if (!back) {
      link = findMainLink(to)?.link ?? null;
    }
    const state = { to, from: location.pathname, back, menu: Boolean(nav), keyboard: keyboard && !traverse };

    const travels = link && (nav?.contains(link) || !link.closest(".site-header, .site-footer"));
    const words = back ? titleWords() : travels ? linkWords(link) : null;
    if (words?.boxes.some((box) => box && onScreen(box))) {
      const wrapped = wrap(words, lineStarts(words.boxes));
      if (wrapped) {
        undo.push(wrapped.undo);
        Object.assign(state, { text: words.text, boxes: words.boxes, lines: wrapped.pieces.length });
      }
    }
    if (nav) undo.push(name(nav.querySelector(".menu-close"), "menu-glyph"));

    const field = back && document.querySelector("[data-search] .search-field");
    if (link?.matches(".header-actions a:not(.lang-switch)")) {
      state.button = boxOf(link);
      state.icon = boxOf(link.firstElementChild);
    } else if (field && onScreen(boxOf(field))) {
      state.field = boxOf(field);
      state.icon = boxOf(field.firstElementChild);
      undo.push(name(field, "search-field"), name(field.firstElementChild, "search-icon"));
    }

    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
    }
  });

  window.addEventListener("pagehide", () => {
    for (const restore of undo) restore();
    undo = [];
  });
}
