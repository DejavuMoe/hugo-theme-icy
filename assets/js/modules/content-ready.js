const EVENT = "icy:content";

export function onContent(init) {
  init(document);
  document.addEventListener(EVENT, (event) => init(event.detail.root));
}

export function contentReady(root) {
  document.dispatchEvent(new CustomEvent(EVENT, { detail: { root } }));
}

export function claim(root, selector, key) {
  const found = [...root.querySelectorAll(selector)];
  if (root instanceof Element && root.matches(selector)) found.unshift(root);
  return found.filter((el) => {
    const marks = (el.dataset.enhanced ?? "").split(" ");
    if (marks.includes(key)) return false;
    el.dataset.enhanced = [...marks.filter(Boolean), key].join(" ");
    return true;
  });
}
