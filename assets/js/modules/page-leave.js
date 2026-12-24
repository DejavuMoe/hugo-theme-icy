/**
 * Leaving a page. Names what the reader touched and tells the next page
 * (page-reveal.js) about it through sessionStorage:
 *   - a link whose words are the next page's title (a row, a tag, a search
 *     result, a menu item); on the way back, the title itself;
 *   - the header's search button; on the way back, the search field.
 */
import { KEY } from "./motion-kit.js";
import { boxOf, lineStarts, linkWords, name, onScreen, opening, pathOf, reduced, titleWords, wrap } from "./page-words.js";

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
    if (!traverse) link = leadsThere(clicked) ? clicked : null;
    else if (!back) link = [...document.querySelectorAll("main a[href]")].find((a) => leadsThere(a) && onScreen(boxOf(a)));
    const state = { to, from: location.pathname, back, menu: Boolean(nav), keyboard: keyboard && !traverse };

    // The words that travel. Links in the header row and the footer are there
    // on the next page too: they stay.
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
      // Storage blocked: the pages cross-fade.
    }
  });

  // The page may return from the back/forward cache: leave it as it was.
  window.addEventListener("pagehide", () => {
    for (const restore of undo) restore();
    undo = [];
  });
}
