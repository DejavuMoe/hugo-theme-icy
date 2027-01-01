const STORAGE_KEY = "color-scheme";
const SYSTEM = "light dark";

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

const pinned = (value) => (value === "light" || value === "dark" ? value : null);

function readStored() {
  try {
    return pinned(localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
}

function writeStored(value) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
  }
}

export function initColorScheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const tints = [...document.querySelectorAll('meta[name="theme-color"][data-scheme]')];
  const button = document.querySelector("[data-theme-toggle]");
  const choices = [...document.querySelectorAll("[data-scheme-set]")];
  if (!meta || (!button && !choices.length)) return;

  let chosen = pinned(meta.content.trim());

  const apply = (value) => {
    chosen = value;
    meta.content = value ?? SYSTEM;
    if (value) document.documentElement.dataset.colorScheme = value;
    else delete document.documentElement.dataset.colorScheme;
    for (const tint of tints) {
      const scheme = tint.dataset.scheme;
      tint.setAttribute("media", value ? (scheme === value ? "all" : "not all") : `(prefers-color-scheme: ${scheme})`);
    }
  };

  const rendered = () => chosen ?? (systemDark.matches ? "dark" : "light");

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const FADE_MS = 450;
  const FADE_MS_REDUCED = 250;
  const MENU_FADE_MS = 220;
  const MENU_FADE_MS_REDUCED = 150;
  let fadeTimer = 0;
  let fadeTarget = null;

  const fade = (value, target = document.documentElement) => {
    window.clearTimeout(fadeTimer);
    if (fadeTarget && fadeTarget !== target) fadeTarget.classList.remove("is-theme-fading");
    fadeTarget = target;
    target.classList.add("is-theme-fading");
    apply(value);
    const scoped = target !== document.documentElement;
    const ms = scoped
      ? (reducedMotion.matches ? MENU_FADE_MS_REDUCED : MENU_FADE_MS)
      : (reducedMotion.matches ? FADE_MS_REDUCED : FADE_MS);
    fadeTimer = window.setTimeout(() => {
      target.classList.remove("is-theme-fading");
      if (fadeTarget === target) fadeTarget = null;
    }, ms + 50);
  };

  const REVEAL_MS = 650;
  let reveals = 0;
  const reveal = (value) => {
    const run = ++reveals;
    const root = document.documentElement;
    const box = button.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add("is-theme-revealing");
    const transition = document.startViewTransition(() => apply(value));
    transition.ready
      .then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: REVEAL_MS, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => {});
    transition.finished.finally(() => {
      if (run === reveals) root.classList.remove("is-theme-revealing");
    });
  };

  button?.addEventListener("click", () => {
    const system = systemDark.matches ? "dark" : "light";
    const target = rendered() === "dark" ? "light" : "dark";
    const value = target === system ? null : target;
    writeStored(value);
    if (document.startViewTransition && !reducedMotion.matches) reveal(value);
    else fade(value);
    markChoices();
  });

  const markChoices = () => {
    const current = chosen ?? "system";
    for (const choice of choices) choice.setAttribute("aria-pressed", String(choice.dataset.schemeSet === current));
  };
  for (const choice of choices) {
    choice.addEventListener("click", () => {
      const value = choice.dataset.schemeSet === "system" ? null : choice.dataset.schemeSet;
      writeStored(value);
      fade(value, choice.closest(".site-nav:popover-open") ?? document.documentElement);
      markChoices();
    });
  }
  markChoices();

  const sync = () => {
    const stored = readStored();
    if (stored === undefined) return;
    if (stored !== chosen) apply(stored);
    markChoices();
  };
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) sync();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) sync();
  });
  document.addEventListener("prerenderingchange", sync);

  if (button) button.hidden = false;
}
