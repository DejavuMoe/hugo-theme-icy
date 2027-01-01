const raw = document.getElementById("icy-analytics")?.textContent;
let settings = {};
try {
  settings = JSON.parse(raw || "{}");
} catch {
}

window.plausible ??= (...args) => {
  window.plausible.q ??= [];
  window.plausible.q.push(args);
};
window.plausible.init ??= (options) => {
  window.plausible.o = options || {};
};
window.plausible.init(settings.endpoint ? { endpoint: settings.endpoint } : {});
