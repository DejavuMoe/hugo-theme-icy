import { closeWithInvoker } from "./popover-layout.js";
import { rafThrottle, safeDecode } from "./dom.js";
import { kit } from "./motion-kit.js";

const READING_LINE = 0.25;

export function initToc() {
  const tocs = [...document.querySelectorAll("[data-toc]")];
  if (!tocs.length) return;

  const links = new Map();
  for (const toc of tocs) {
    for (const a of toc.querySelectorAll('a[href^="#"]')) {
      const id = safeDecode(a.hash.slice(1));
      if (!links.has(id)) links.set(id, []);
      links.get(id).push(a);
    }
  }

  const headings = [...links.keys()]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  if (!headings.length) return;

  const rail = document.querySelector(".toc-rail");
  let currentId = null;

  const inRail = (id) => (links.get(id) ?? []).find((a) => rail?.contains(a));

  const setCurrent = (id) => {
    if (id === currentId) return;
    const last = currentId;
    const change = () => {
      for (const a of links.get(last) ?? []) a.removeAttribute("aria-current");
      for (const a of links.get(id) ?? []) a.setAttribute("aria-current", "location");
      currentId = id;
      keepVisibleInRail(id);
    };
    if (kit()) kit().slideMarker(rail, inRail(last), inRail(id), change);
    else change();
  };

  const keepVisibleInRail = (id) => {
    if (!rail || rail.scrollHeight <= rail.clientHeight) return;
    const link = inRail(id);
    if (!link) return;
    const r = rail.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    if (l.top < r.top || l.bottom > r.bottom) {
      rail.scrollTop += l.top - r.top - r.height / 3;
    }
  };

  const recompute = () => {
    const line = window.innerHeight * READING_LINE;
    let lo = 0;
    let hi = headings.length - 1;
    let active = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      let probe = mid;
      let r = headings[probe].getBoundingClientRect();
      while (!r.width && !r.height && probe < hi) r = headings[++probe].getBoundingClientRect();
      if ((r.width || r.height) && r.top <= line) {
        active = probe;
        lo = probe + 1;
      } else {
        hi = mid - 1;
      }
    }
    setCurrent(headings[active]?.id ?? null);
  };

  const schedule = rafThrottle(recompute);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  schedule();

  const sheet = document.getElementById("toc-sheet");
  const fab = document.querySelector(".toc-fab");
  if (sheet && fab) closeWithInvoker(sheet, fab);
  sheet?.addEventListener("click", (event) => {
    if (event.target.closest("a")) sheet.hidePopover();
  });
  sheet?.addEventListener("toggle", (event) => {
    if (event.newState !== "open") return;
    const scroller = sheet.querySelector(".toc-sheet-scroll") ?? sheet;
    const link = (links.get(currentId) ?? []).find((a) => sheet.contains(a));
    if (!link) return;
    const s = scroller.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    scroller.scrollTop += l.top - s.top - s.height / 2 + l.height / 2;
  });
}
