/**
 * What the two halves of a page change share (page-leave.js on the page being
 * left, page-reveal.js on the one that opens): the words of a link or a
 * heading, where each character is drawn, and spans around single lines, so
 * each line moves on its own when a one-line row becomes a two-line title.
 */

const MAX_PIECES = 6;

export const pathOf = (url) => new URL(url, location.href).pathname;
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** [left, top, right, bottom] in the window. */
const sides = (rect) => [rect.left, rect.top, rect.right, rect.bottom].map((n) => Math.round(n * 100) / 100);
export const boxOf = (el) => sides(el.getBoundingClientRect());
export const onScreen = ([left, top, right, bottom]) => right > left && bottom > 0 && top < innerHeight;

/** Puts back what page-reveal.js named, for a page left before it has settled. */
export const opening = { settle() {} };

/** Name an element for the transition; returns how to take the name back. */
export function name(el, value) {
  el.style.viewTransitionName = value;
  return () => { el.style.viewTransitionName = ""; };
}

/** The page title's own words: the heading's first text, without status flags. */
export function titleWords() {
  const h1 = document.querySelector("main h1:not(.visually-hidden)");
  const text = [...(h1?.childNodes ?? [])].find((node) => node.nodeType === 3 && node.data.trim());
  return read(text ? [text] : []);
}

/** A link's words: search highlights joined, a tag's "#" and count left out. */
export function linkWords(link) {
  const walker = document.createTreeWalker(link.querySelector(".term-name") ?? link, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return read(nodes, link.rel === "tag" ? /[\s#]/ : /\s/);
}

function read(nodes, skip = /\s/) {
  const range = document.createRange();
  const chars = [];
  for (const node of nodes) {
    let at = 0;
    for (const char of node.data) {
      range.setStart(node, at);
      range.setEnd(node, at + char.length);
      const rect = range.getClientRects()[0];
      chars.push({ char, node, at, end: at + char.length, box: rect?.width ? sides(rect) : null });
      at += char.length;
    }
  }
  while (chars.length && skip.test(chars[0].char)) chars.shift();
  while (chars.length && skip.test(chars.at(-1).char)) chars.pop();
  return { chars, text: chars.map(({ char }) => char).join(""), boxes: chars.map(({ box }) => box) };
}

/** Indexes at which the text continues on a new line. */
export function lineStarts(boxes) {
  let last = null;
  return boxes.flatMap((box, i) => {
    if (!box) return [];
    const wrapped = last && Math.abs(box[1] - last[1]) > (last[3] - last[1]) / 2;
    last = box;
    return wrapped ? [i] : [];
  });
}

/** The box around characters [from, to). */
export function around(boxes, from, to) {
  const drawn = boxes.slice(from, to).filter(Boolean);
  return drawn.length
    ? [0, 1, 2, 3].map((side) => Math[side < 2 ? "min" : "max"](...drawn.map((box) => box[side])))
    : null;
}

/**
 * A named span (title-1, title-2…) around each piece of the words, cut at
 * `cuts` and where a highlight begins or ends. Returns { pieces, undo }, or
 * null when there are too many.
 */
export function wrap({ chars }, cuts) {
  const pieces = [];
  chars.forEach((c, i) => {
    if (!i || cuts.includes(i) || c.node !== chars[i - 1].node) pieces.push({ from: i, to: i });
    if (c.char.trim()) pieces.at(-1).to = i + 1; // no trailing space
  });
  if (!pieces.length || pieces.length > MAX_PIECES) return null;
  // Last piece first: earlier offsets into a shared text node stay right.
  for (const [i, piece] of [...pieces.entries()].reverse()) {
    const range = document.createRange();
    range.setStart(chars[piece.from].node, chars[piece.from].at);
    range.setEnd(chars[piece.to - 1].node, chars[piece.to - 1].end);
    piece.span = document.createElement("span");
    piece.span.style.cssText = `view-transition-name:title-${i + 1};view-transition-class:title`;
    range.surroundContents(piece.span);
  }
  const undo = () => {
    for (const { span } of pieces) {
      const parent = span.parentNode;
      span.replaceWith(...span.childNodes);
      parent?.normalize();
    }
  };
  return { pieces, undo };
}
