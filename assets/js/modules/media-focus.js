const EVENT = "icy:media-focus";

export function claimMediaFocus(element) {
  document.dispatchEvent(new CustomEvent(EVENT, { detail: element }));
}

export function onMediaFocus(callback) {
  document.addEventListener(EVENT, (event) => callback(event.detail));
}
