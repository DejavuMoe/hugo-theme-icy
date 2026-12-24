/**
 * Tabs (WAI-ARIA tabs pattern, manual activation by click / automatic by
 * arrow keys, mirrored in right-to-left pages). Markup comes fully rendered from the build; this only switches
 * panels. Panels hidden with hidden="until-found" that find-in-page reveals
 * fire `beforematch`, which selects their tab. The change is carried by
 * tabs-motion.js.
 */
import { claim } from "./content-ready.js";
import { isRTL } from "./dom.js";
import { kit } from "./motion-kit.js";

export function initTabs(scope = document) {
  for (const root of claim(scope, "[data-tabs]", "tabs")) setup(root);
}

function setup(root) {
  const tabs = [...root.querySelectorAll(':scope > .tabs-list > [role="tab"]')];
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
  if (!tabs.length || panels.some((p) => !p)) return;

  const select = (index, how) => {
    const last = tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    const apply = () => {
      tabs.forEach((tab, i) => {
        const on = i === index;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on) panels[i].removeAttribute("hidden");
        else panels[i].setAttribute("hidden", "until-found");
      });
    };
    if (kit()) kit().changeTab({ root, tabs, panels, last, index, ...how }, apply);
    else apply();
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", (event) => select(i, { keyboard: event.detail === 0 }));
    tab.addEventListener("keydown", (event) => {
      const last = tabs.length - 1;
      const after = i === last ? 0 : i + 1;
      const before = i === 0 ? last : i - 1;
      const rtl = event.key.startsWith("Arrow") && isRTL(root);
      const next = {
        ArrowRight: rtl ? before : after,
        ArrowLeft: rtl ? after : before,
        Home: 0,
        End: last,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next, { keyboard: true });
      tabs[next].focus();
    });
  });

  panels.forEach((panel, i) => {
    panel.addEventListener("beforematch", () => select(i, { still: true }));
  });

  root.classList.add("is-enhanced");
}
