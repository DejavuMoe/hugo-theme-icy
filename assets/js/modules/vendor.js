globalThis.__icyVendor ??= new Map();
const scripts = globalThis.__icyVendor;

export function vendorScripts(name) {
  try {
    const data = JSON.parse(document.getElementById("icy-vendor")?.textContent || "{}");
    return Array.isArray(data[name]) ? data[name] : [];
  } catch {
    return [];
  }
}

function insert({ src, integrity }) {
  if (!scripts.has(src)) {
    const script = document.createElement("script");
    script.src = src;
    if (integrity) {
      script.integrity = integrity;
      script.crossOrigin = "anonymous";
    }
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          scripts.delete(src);
          reject(new Error(`could not load ${src}`));
        };
        document.head.append(script);
      }),
    );
  }
  return scripts.get(src);
}

export function loadVendor(name) {
  const list = vendorScripts(name);
  if (!list.length) return Promise.reject(new Error(`no vendor scripts for "${name}"`));
  return list.reduce((ready, script) => ready.then(() => insert(script)), Promise.resolve());
}
