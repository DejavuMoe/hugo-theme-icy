const MAX_PIECES = 6;
const ORIGIN_KEY = "icy:origin";
const MAX_ORIGINS = 30;

export const pathOf = (url) => new URL(url, location.href).pathname;
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const sides = (rect) => [rect.left, rect.top, rect.right, rect.bottom].map((n) => Math.round(n * 100) / 100);
export const boxOf = (el) => sides(el.getBoundingClientRect());
export const onScreen = ([left, top, right, bottom]) => right > left && bottom > 0 && top < innerHeight;

function readOrigins() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(ORIGIN_KEY) || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function rememberLink(fromPath, toPath, index) {
  try {
    const map = readOrigins();
    const pair = `${fromPath}\0${toPath}`;
    delete map[pair];
    map[pair] = index;
    const keys = Object.keys(map);
    while (keys.length > MAX_ORIGINS) delete map[keys.shift()];
    sessionStorage.setItem(ORIGIN_KEY, JSON.stringify(map));
  } catch {
  }
}

export function findMainLink(pathname, expectedText = null) {
  const matches = [...document.querySelectorAll("main a[href]")].filter((a) => pathOf(a.href) === pathname);
  const remembered = readOrigins()[`${location.pathname}\0${pathname}`];
  if (Number.isInteger(remembered)) {
    if (remembered < 0) return null;
    const link = matches[remembered];
    if (!link || !onScreen(boxOf(link))) return null;
    const words = linkWords(link);
    return expectedText === null || words.text === expectedText ? { link, words } : null;
  }
  for (const link of matches) {
    if (!onScreen(boxOf(link))) continue;
    const words = linkWords(link);
    if (expectedText === null || words.text === expectedText) return { link, words };
  }
  return null;
}

export const opening = { settle() {} };

export function name(el, value) {
  el.style.viewTransitionName = value;
  return () => { el.style.viewTransitionName = ""; };
}

export function titleWords() {
  const h1 = document.querySelector("main h1:not(.visually-hidden)");
  const text = [...(h1?.childNodes ?? [])].find((node) => node.nodeType === 3 && node.data.trim());
  return read(text ? [text] : []);
}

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

export function lineStarts(boxes) {
  let last = null;
  return boxes.flatMap((box, i) => {
    if (!box) return [];
    const wrapped = last && Math.abs(box[1] - last[1]) > (last[3] - last[1]) / 2;
    last = box;
    return wrapped ? [i] : [];
  });
}

export function around(boxes, from, to) {
  const drawn = boxes.slice(from, to).filter(Boolean);
  return drawn.length
    ? [0, 1, 2, 3].map((side) => Math[side < 2 ? "min" : "max"](...drawn.map((box) => box[side])))
    : null;
}

export function wrap({ chars }, cuts) {
  const pieces = [];
  chars.forEach((c, i) => {
    if (!i || cuts.includes(i) || c.node !== chars[i - 1].node) pieces.push({ from: i, to: i });
    if (c.char.trim()) pieces.at(-1).to = i + 1;
  });
  if (!pieces.length || pieces.length > MAX_PIECES) return null;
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
