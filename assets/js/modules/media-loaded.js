const mark = (img) => {
  if (img.complete && img.naturalWidth) img.closest(".media-frame")?.setAttribute("data-loaded", "");
};

export function initMediaLoaded() {
  document.addEventListener("load", (event) => {
    if (event.target instanceof HTMLImageElement) mark(event.target);
  }, true);
  for (const img of document.querySelectorAll(".media-frame img")) mark(img);
}
