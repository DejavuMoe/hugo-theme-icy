import { claim } from "./content-ready.js";

const RESET_MS = 2000;

let status = null;

async function copyText(text, button) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.cssText = "position:fixed;inset:0 auto auto 0;opacity:0";
  document.body.append(area);
  area.select();
  try {
    if (!document.execCommand("copy")) throw new Error("copy refused");
  } finally {
    area.remove();
    button.focus({ preventScroll: true });
  }
}

export function initCodeCopy(root = document) {
  const buttons = claim(root, "[data-code-copy]", "copy");
  if (!buttons.length) return;

  if (!status) {
    status = document.createElement("span");
    status.className = "visually-hidden";
    status.setAttribute("role", "status");
    document.body.append(status);
  }

  for (const button of buttons) {
    const block = button.closest("[data-code-block]");
    let timer = 0;

    button.addEventListener("click", async () => {
      const code = block?.querySelector("pre code");
      if (!code) return;
      const clone = code.cloneNode(true);
      for (const el of clone.querySelectorAll(".ln, .lnt")) el.remove();
      const cells = block.querySelectorAll(".lntd:last-child code");
      const text = cells.length ? [...cells].map((c) => c.textContent).join("") : clone.textContent;

      let state;
      try {
        await copyText(text.replace(/\n$/, ""), button);
        state = "copied";
      } catch {
        state = "failed";
      }
      delete button.dataset.state;
      void button.offsetWidth;
      button.dataset.state = state;
      status.textContent = state === "copied" ? button.dataset.labelCopied : button.dataset.labelFailed;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        delete button.dataset.state;
        status.textContent = "";
      }, RESET_MS);
    });

    button.hidden = false;
  }
}
