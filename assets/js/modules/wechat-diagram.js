import { balance, formatColor, parseColor } from "./wechat-color.js";
import { loadVendor } from "./vendor.js";

const COLUMN = 343;
const SCALE = 3;
const MAX_SIDE = 8192;

const INK = ["fg", "muted", "line", "border", "accent", "critical", "error"].concat(
  Array.from({ length: 8 }, (_, i) => `series-${i + 1}`),
);
const LAYERS = { bg: 0, surface: 0.1, "surface-alt": 0.05 };

const SVG_STYLE = [
  "display", "dominant-baseline", "fill", "fill-opacity", "fill-rule", "font-family", "font-size", "font-style",
  "font-weight", "letter-spacing", "opacity", "paint-order", "stroke", "stroke-dasharray", "stroke-dashoffset",
  "stroke-linecap", "stroke-linejoin", "stroke-opacity", "stroke-width", "text-anchor", "visibility",
];

function standalone(svg, width, height) {
  const copy = svg.cloneNode(true);
  const sources = [svg, ...svg.querySelectorAll("*")];
  const targets = [copy, ...copy.querySelectorAll("*")];
  for (const [i, source] of sources.entries()) {
    const style = getComputedStyle(source);
    for (const property of SVG_STYLE) targets[i].style.setProperty(property, style.getPropertyValue(property));
  }
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  copy.style.removeProperty("max-width");
  copy.style.setProperty("display", "block");
  return new XMLSerializer().serializeToString(copy);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("the diagram could not be drawn as an image"));
    image.src = url;
  });
}

async function paint(svg, size, context) {
  const url = URL.createObjectURL(new Blob([standalone(svg, size.width, size.height)], { type: "image/svg+xml" }));
  try {
    const image = await loadImage(url);
    const { canvas } = context;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, size.x, 0, size.width * size.scale, size.height * size.scale);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function compose(base, lit, veil) {
  const out = new ImageData(base.width, base.height);
  const layers = Object.entries(LAYERS).map(([name, opacity]) => ({ data: lit[name].data, opacity }));
  const tint = [veil.r * 255, veil.g * 255, veil.b * 255];
  for (let i = 0; i < base.data.length; i += 4) {
    const total = base.data[i + 3] / 255;
    if (!total) continue;
    let covered = 0;
    let veiled = 0;
    for (const layer of layers) {
      const share = Math.min(1, Math.max(0, ((layer.data[i] - base.data[i]) * total) / 255));
      covered += share;
      veiled += share * layer.opacity;
    }
    const alpha = Math.max(0, total - covered) + veiled;
    if (alpha <= 0) continue;
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round((base.data[i + c] * total + tint[c] * veiled) / alpha);
    out.data[i + 3] = Math.round(alpha * 255);
  }
  return out;
}

export async function renderDiagram(source, layoutWidth = COLUMN) {
  await loadVendor("pele");
  if (!globalThis.pele?.mount) throw new Error("Pele is not available");

  const stage = document.createElement("div");
  stage.className = "wechat-stage";
  stage.inert = true;
  const figure = document.createElement("figure");
  figure.className = "pele-figure";
  figure.style.inlineSize = `${Math.max(layoutWidth, COLUMN)}px`;
  const container = document.createElement("div");
  container.className = "pele-diagram";
  figure.append(container);
  stage.append(figure);
  document.body.append(stage);

  try {
    const probe = document.createElement("span");
    figure.append(probe);
    const themed = (name) => {
      probe.style.color = `var(--pele-${name})`;
      return balance(parseColor(getComputedStyle(probe).color));
    };
    const palette = Object.fromEntries(INK.map((name) => [name, formatColor(themed(name))]));
    const veil = themed("fg");
    probe.remove();
    for (const [name, value] of Object.entries(palette)) figure.style.setProperty(`--pele-${name}`, value);
    const light = (lit) => {
      for (const name of Object.keys(LAYERS)) figure.style.setProperty(`--pele-${name}`, name === lit ? "#fff" : "#000");
    };

    light(null);
    globalThis.pele.mount(container, source, {
      fontSize: Number.parseFloat(getComputedStyle(container).fontSize) || 14,
      config: { flowchart: { nodeSpacing: 28, rankSpacing: 40 } },
      links: false,
      images: false,
    });
    const svg = container.querySelector("svg");
    if (!svg) throw new Error("Pele drew nothing");

    const box = svg.viewBox.baseVal;
    const rect = svg.getBoundingClientRect();
    const width = Math.ceil(box?.width || rect.width);
    const height = Math.ceil(box?.height || rect.height);
    if (!width || !height) throw new Error("the diagram has no size");

    const frame = Math.max(width, COLUMN);
    const scale = Math.min(SCALE, MAX_SIDE / frame, MAX_SIDE / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(frame * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const size = { width, height, scale, x: ((frame - width) / 2) * scale };

    const base = await paint(svg, size, context);
    const lit = {};
    for (const name of Object.keys(LAYERS)) {
      light(name);
      lit[name] = await paint(svg, size, context);
    }
    context.putImageData(compose(base, lit, veil), 0, 0);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("the diagram could not be saved as a PNG");
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    stage.remove();
  }
}
