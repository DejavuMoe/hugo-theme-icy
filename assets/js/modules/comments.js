const MARGIN = "100% 0px";
const WARM_MARGIN = "300% 0px";
const CSS_WAIT_MS = 3000;

const stylesheets = new Map();

function ensureStylesheet(shell) {
  const href = shell.dataset.ecokuCss;
  if (!href) return null;
  if (!stylesheets.has(href)) {
    let done = null;
    const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((l) => l.getAttribute("href") === href);
    if (link) {
      done = Promise.resolve();
    } else {
      const sheet = document.createElement("link");
      sheet.rel = "stylesheet";
      sheet.href = href;
      sheet.crossOrigin = "anonymous";
      if (shell.dataset.ecokuCssIntegrity) sheet.integrity = shell.dataset.ecokuCssIntegrity;
      done = new Promise((resolve) => {
        sheet.onload = sheet.onerror = resolve;
        window.setTimeout(resolve, CSS_WAIT_MS);
      });
      document.head.append(sheet);
    }
    stylesheets.set(href, done);
  }
  return stylesheets.get(href);
}

function preconnect(urls) {
  const origins = new Set();
  for (const url of urls) {
    try {
      const { origin } = new URL(url, location.href);
      if (origin !== location.origin) origins.add(origin);
    } catch {
    }
  }
  for (const origin of origins) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue;
    for (const cors of [false, true]) {
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = origin;
      if (cors) link.crossOrigin = "anonymous";
      document.head.append(link);
    }
  }
}

const ARROW = /^\s*([‹«←])\s*|\s*([›»→])\s*$/;

function tidyPager(root) {
  for (const button of root.querySelectorAll(".ecoku-pager-button")) {
    const text = button.childNodes.length === 1 && button.firstChild.nodeType === Node.TEXT_NODE
      ? button.firstChild.data : null;
    const match = text?.match(ARROW);
    if (!match) continue;
    const chevron = document.createElement("span");
    chevron.className = "ecoku-pager-chevron";
    chevron.dataset.dir = match[1] ? "prev" : "next";
    chevron.setAttribute("aria-hidden", "true");
    const label = text.replace(ARROW, "");
    if (match[1]) button.replaceChildren(chevron, label);
    else button.replaceChildren(label, chevron);
  }
}

function watchEcoku(shell) {
  const observer = new MutationObserver(() => tidyPager(shell));
  observer.observe(shell, { childList: true, subtree: true, characterData: true });
}

export function initComments() {
  for (const shell of document.querySelectorAll("[data-comments-loader]")) {
    if (shell.matches("[data-ecoku-comments]")) watchEcoku(shell);
    const loaderBox = shell.querySelector("[data-ecoku-loader]");
    const statusEl = shell.querySelector("[data-ecoku-status]");
    const retryBtn = shell.querySelector("[data-ecoku-retry]");

    const load = async () => {
      if (shell.dataset.commentsLoaded) return;
      shell.dataset.commentsLoaded = "true";
      if (loaderBox) loaderBox.hidden = true;
      if (retryBtn) retryBtn.hidden = true;
      await ensureStylesheet(shell);
      const script = document.createElement("script");
      script.src = shell.dataset.commentsLoader;
      script.async = true;
      script.onerror = () => {
        script.remove();
        delete shell.dataset.commentsLoaded;
        if (statusEl && shell.dataset.errorText) statusEl.textContent = shell.dataset.errorText;
        if (loaderBox) loaderBox.hidden = false;
        if (retryBtn) retryBtn.hidden = false;
        window.addEventListener("online", load, { once: true });
      };
      document.body.append(script);
    };

    retryBtn?.addEventListener("click", () => {
      if (!shell.dataset.commentsLoaded) load();
    });

    const wantsComments = location.hash && shell.closest("#comments") &&
      (location.hash === "#comments" || /comment/i.test(location.hash));
    if (wantsComments || !("IntersectionObserver" in window)) {
      load();
      continue;
    }
    const warm = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      warm.disconnect();
      ensureStylesheet(shell);
      preconnect([shell.dataset.commentsLoader, shell.dataset.serverUrl].filter(Boolean));
    }, { rootMargin: WARM_MARGIN });
    warm.observe(shell);

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        load();
      }
    }, { rootMargin: MARGIN });
    observer.observe(shell);
  }
}
