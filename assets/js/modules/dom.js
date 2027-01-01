export const yieldToMain = () =>
  globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0));

export const safeDecode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export const rafThrottle = (fn) => {
  let frame = 0;
  return () => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        fn();
      });
    }
  };
};

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const isRTL = (element) => getComputedStyle(element).direction === "rtl";
