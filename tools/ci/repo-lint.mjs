#!/usr/bin/env node
/**
 * Repository invariant checks (Node.js standard library only).
 *
 *   node tools/ci/repo-lint.mjs [--site <publicDir>]
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([".git", "node_modules", "public", "resources"]);
const BINARY_EXT = new Set([
  ".avif", ".flac", ".gif", ".ico", ".jpeg", ".jpg", ".m4a", ".mp3", ".mp4",
  ".ogg", ".opus", ".png", ".webp", ".woff", ".woff2", ".zip",
]);
const MEDIA_EXT = /\.(avif|flac|gif|jpe?g|m4a|mp3|mp4|ogg|opus|png|svg|webm|webp)$/i;
const TEXT_ROOT_FILES = new Set([
  ".editorconfig", ".gitattributes", ".gitignore", "AGENTS.md", "CLAUDE.md",
  "LICENSE", "README.md", "README.zh-CN.md", "SECURITY.md", "biome.jsonc",
  "go.mod", "hugo.toml", "theme.toml",
]);

function posix(p) {
  return p.split(path.sep).join("/");
}

// runAllChecks walks the same trees many times; share one cache per run.
let walkCache = null;

async function walk(dir, { skipSiteOutputs = true } = {}) {
  if (!existsSync(dir)) return [];
  const key = path.resolve(dir) + (skipSiteOutputs ? "" : "|all");
  if (walkCache?.has(key)) return walkCache.get(key);
  const pending = (async () => {
    const out = [];
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          if (entry.name === ".git" || entry.name === "node_modules" || skipSiteOutputs) continue;
        }
        out.push(...(await walk(path.join(dir, entry.name), { skipSiteOutputs })));
      } else {
        out.push(path.join(dir, entry.name));
      }
    }
    return out;
  })();
  if (walkCache) walkCache.set(key, pending);
  return pending;
}

export async function checkLineEndings(root) {
  const errors = [];
  if (existsSync(path.join(root, ".git"))) {
    try {
      const out = execFileSync("git", ["ls-files", "--eol"], {
        cwd: root,
        encoding: "utf8",
      });
      for (const line of out.split(/\r?\n/)) {
        if (/(i|w)\/crlf\b/.test(line)) {
          errors.push(`CRLF in git index/working tree (${line.trim()}). Convert to LF.`);
        }
      }
    } catch {
      // Fall back to direct file scan when git is unavailable.
    }
  }
  const scanDirs = ["layouts", "assets", "tools", "i18n", "archetypes", "exampleSite", ".github"];
  const files = [];
  for (const name of TEXT_ROOT_FILES) {
    const p = path.join(root, name);
    if (existsSync(p)) files.push(p);
  }
  for (const d of scanDirs) {
    files.push(...(await walk(path.join(root, d))));
  }
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (BINARY_EXT.has(ext) || f.endsWith(".hugo_build.lock")) continue;
    const raw = await fs.readFile(f);
    if (raw.includes(0)) continue;
    if (raw.includes("\r\n")) {
      errors.push(`${posix(path.relative(root, f))}: contains CRLF line endings; convert to LF.`);
    }
  }
  return errors;
}

export async function checkSecretsAndPaths(root) {
  const errors = [];
  const pattern =
    /[A-Za-z]:\\Users\\|\/(?:Users|home)\/[A-Za-z0-9._-]+\/|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
  for (const f of await walk(root)) {
    const rel = posix(path.relative(root, f));
    const ext = path.extname(f).toLowerCase();
    if (
      BINARY_EXT.has(ext) ||
      rel === "tools/ci/package-lock.json" ||
      rel === "tools/ci/repo-lint.mjs" ||
      rel === "tools/ci/repo-lint.test.mjs" ||
      rel === "exampleSite/.hugo_build.lock"
    ) {
      continue;
    }
    const text = await fs.readFile(f, "utf8");
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (pattern.test(lines[i])) {
        errors.push(
          `${rel}:${i + 1}: potential private path or credential matched; remove personal paths/secrets from public repo.`,
        );
      }
    }
  }
  return errors;
}

export async function checkToolsDeps(root) {
  const errors = [];
  for (const f of await walk(root)) {
    const rel = posix(path.relative(root, f));
    if (path.basename(f) === "package.json" && rel !== "tools/ci/package.json") {
      errors.push(`${rel}: extra package.json not allowed; keep npm dependencies strictly in tools/ci/package.json.`);
    }
  }
  for (const f of (await walk(path.join(root, "tools"))).filter((p) => p.endsWith(".mjs"))) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    for (const m of text.matchAll(/^\s*import\s+[\s\S]*?\bfrom\s+["']([^"']+)["']/gm)) {
      const spec = m[1];
      if (!spec.startsWith("node:") && !spec.startsWith(".")) {
        errors.push(`${rel}: non-stdlib import ${JSON.stringify(spec)}; tools/*.mjs must use Node stdlib only.`);
      }
    }
  }
  return errors;
}

export async function checkThemeImages(root) {
  const errors = [];
  const expected = [
    ["images/screenshot.png", 1500, 1000],
    ["images/tn.png", 900, 600],
  ];
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const [rel, wantW, wantH] of expected) {
    const full = path.join(root, rel);
    if (!existsSync(full)) {
      errors.push(`${rel}: missing required theme image.`);
      continue;
    }
    const buf = await fs.readFile(full);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      errors.push(`${rel}: invalid PNG header.`);
      continue;
    }
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w !== wantW || h !== wantH) {
      errors.push(`${rel}: expected ${wantW}x${wantH}, got ${w}x${h}.`);
    }
  }
  return errors;
}

export async function checkShortcodeParams(root) {
  const errors = [];
  const dir = path.join(root, "layouts/_shortcodes");
  for (const f of (await walk(dir)).filter((p) => p.endsWith(".html")).sort()) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    const usesHelper = text.includes("func/shortcode-params.html");
    const rejectsAll = /\bwith\s+\$?\.Params\b[\s\S]{0,120}\berrorf\b/.test(text);
    if (!usesHelper && !rejectsAll) {
      errors.push(
        `${rel}: shortcode must validate parameters via partial "func/shortcode-params.html" or explicitly reject .Params with errorf.`,
      );
    }
  }
  return errors;
}

export async function checkSinglePartialReturn(root) {
  const errors = [];
  const dir = path.join(root, "layouts/_partials");
  for (const f of (await walk(dir)).filter((p) => p.endsWith(".html")).sort()) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    const matches = [...text.matchAll(/\{\{-?\s*return\b/g)];
    if (!matches.length) continue;
    if (matches.length > 1) {
      errors.push(
        `${rel}: found ${matches.length} return statements; partials returning a value must have exactly one return at the end (Hugo 0.164/0.165 compat).`,
      );
      continue;
    }
    const afterReturn = text.slice(matches[0].index).replace(/^\{\{-?\s*return[\s\S]*?-?\}\}/, "");
    const stripped = afterReturn.replace(/\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}/g, "").trim();
    if (stripped.length > 0) {
      errors.push(
        `${rel}: content follows the return statement; move return to the very end of the partial (Hugo 0.164/0.165 compat).`,
      );
    }
  }
  return errors;
}

export async function checkRemoteFetchWarn(root) {
  const errors = [];
  for (const f of (await walk(path.join(root, "layouts"))).filter((p) => p.endsWith(".html")).sort()) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    if (text.includes("resources.GetRemote") && !text.includes("icy-remote-fetch")) {
      errors.push(
        `${rel}: uses resources.GetRemote without warnidf "icy-remote-fetch" fallback warning.`,
      );
    }
  }
  return errors;
}

export function parseRegistry(regText) {
  const entries = [...regText.matchAll(/\(dict\s+([^)]*(?:\([^)]*\)[^)]*)*)\)/g)].map((m) => m[1]);
  const features = new Map();
  for (const entry of entries) {
    const name = entry.match(/"name"\s+"([^"]+)"/)?.[1];
    if (!name) continue;
    const css = !/"css"\s+false/.test(entry);
    const js = /"js"\s+true/.test(entry);
    const needsRaw = entry.match(/"needs"\s+\(slice([^)]*)\)/)?.[1] ?? "";
    const vendorRaw = entry.match(/"vendor"\s+\(slice([^)]*)\)/)?.[1] ?? "";
    const needs = [...needsRaw.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const vendor = [...vendorRaw.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    features.set(name, { css, js, needs, vendor });
  }
  return features;
}

export async function checkFeatureRegistry(root) {
  const errors = [];
  const regPath = path.join(root, "layouts/_partials/assets/registry.html");
  if (!existsSync(regPath)) return ["layouts/_partials/assets/registry.html: missing feature registry."];
  const features = parseRegistry(await fs.readFile(regPath, "utf8"));

  const cssDir = path.join(root, "assets/css/features");
  const jsDir = path.join(root, "assets/js/features");
  const cssFiles = new Set(
    existsSync(cssDir)
      ? (await fs.readdir(cssDir)).filter((f) => f.endsWith(".css")).map((f) => f.replace(/\.css$/, ""))
      : [],
  );
  const jsFiles = new Set(
    existsSync(jsDir)
      ? (await fs.readdir(jsDir)).filter((f) => f.endsWith(".js")).map((f) => f.replace(/\.js$/, ""))
      : [],
  );

  for (const [name, feat] of features) {
    if (feat.css && !cssFiles.has(name)) {
      errors.push(`assets/css/features/${name}.css: missing stylesheet declared by registry feature "${name}".`);
    }
    if (!feat.css && cssFiles.has(name)) {
      errors.push(`assets/css/features/${name}.css: exists on disk while registry has "css" false for "${name}".`);
    }
    if (feat.js && !jsFiles.has(name)) {
      errors.push(`assets/js/features/${name}.js: missing script declared by registry feature "${name}" ("js" true).`);
    }
    if (!feat.js && jsFiles.has(name)) {
      errors.push(`assets/js/features/${name}.js: exists on disk while registry lacks "js" true for "${name}".`);
    }
    for (const need of feat.needs) {
      if (!features.has(need)) {
        errors.push(`layouts/_partials/assets/registry.html: feature "${name}" depends on unknown feature "${need}".`);
      }
    }
    for (const v of feat.vendor) {
      if (!existsSync(path.join(root, "assets", v))) {
        errors.push(`layouts/_partials/assets/registry.html: feature "${name}" references missing vendor file "assets/${v}".`);
      }
    }
  }
  for (const c of cssFiles) {
    if (!features.has(c)) errors.push(`assets/css/features/${c}.css: unregistered feature stylesheet.`);
  }
  for (const j of jsFiles) {
    if (!features.has(j)) errors.push(`assets/js/features/${j}.js: unregistered feature script.`);
  }

  for (const f of (await walk(path.join(root, "layouts"))).filter((p) => p.endsWith(".html")).sort()) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    for (const m of text.matchAll(/assets\/use\.html[\s\S]{0,80}?"feature"\s+"([^"]+)"/g)) {
      if (!features.has(m[1])) {
        errors.push(`${rel}: references unregistered asset feature "${m[1]}".`);
      }
    }
  }
  return errors;
}

export async function checkVendorManifest(root) {
  const errors = [];
  const vendorDir = path.join(root, "assets/js/vendor");
  const manifestPath = path.join(vendorDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    return ["assets/js/vendor/manifest.json: missing vendor manifest."];
  }
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  } catch (err) {
    return [`assets/js/vendor/manifest.json: invalid JSON (${err.message}).`];
  }
  if (!Array.isArray(manifest.libraries)) {
    return ["assets/js/vendor/manifest.json: expected top-level \"libraries\" array."];
  }

  const declaredFiles = new Set();
  for (const lib of manifest.libraries) {
    if (!lib.name || !lib.version || !lib.upstream || !lib.file || !lib.sha256 || !lib.license) {
      errors.push(`assets/js/vendor/manifest.json: entry "${lib.name ?? "?"}" is missing required fields (name, version, upstream, file, sha256, license).`);
      continue;
    }
    declaredFiles.add(lib.file);
    const jsPath = path.join(vendorDir, lib.file);
    const licPath = path.join(vendorDir, lib.license);
    if (!existsSync(jsPath)) {
      errors.push(`assets/js/vendor/${lib.file}: missing vendored file listed in manifest.json.`);
    } else {
      const actual = crypto.createHash("sha256").update(await fs.readFile(jsPath)).digest("hex");
      if (actual !== lib.sha256.toLowerCase()) {
        errors.push(`assets/js/vendor/${lib.file}: SHA-256 mismatch (manifest ${lib.sha256}, actual ${actual}).`);
      }
    }
    if (!existsSync(licPath)) {
      errors.push(`assets/js/vendor/${lib.license}: missing license file listed in manifest.json.`);
    }
  }

  for (const entry of await fs.readdir(vendorDir)) {
    if (entry.endsWith(".js") && !declaredFiles.has(entry)) {
      errors.push(`assets/js/vendor/${entry}: vendored script is not listed in assets/js/vendor/manifest.json.`);
    }
  }

  const regPath = path.join(root, "layouts/_partials/assets/registry.html");
  if (existsSync(regPath)) {
    const features = parseRegistry(await fs.readFile(regPath, "utf8"));
    for (const [name, feat] of features) {
      for (const v of feat.vendor) {
        const base = path.posix.basename(v);
        if (v.startsWith("js/vendor/") && !declaredFiles.has(base)) {
          errors.push(`assets/js/vendor/manifest.json: registry feature "${name}" vendor "${v}" is not in manifest.json.`);
        }
      }
    }
  }
  return errors;
}

export async function checkVersionSync(root) {
  const errors = [];
  const targetsPath = path.join(root, "layouts/_partials/func/css-targets.html");
  const themeTomlPath = path.join(root, "theme.toml");
  if (!existsSync(targetsPath) || !existsSync(themeTomlPath)) return errors;

  const targetsText = await fs.readFile(targetsPath, "utf8");
  const chrome = targetsText.match(/chrome(\d+)/)?.[1];
  const edge = targetsText.match(/edge(\d+)/)?.[1];
  const firefox = targetsText.match(/firefox(\d+)/)?.[1];
  const safari = targetsText.match(/safari(\d+(?:\.\d+)?)/)?.[1];
  if (!chrome || !edge || !firefox || !safari) {
    errors.push("layouts/_partials/func/css-targets.html: could not extract chrome/edge/firefox/safari target versions.");
  }

  const themeToml = await fs.readFile(themeTomlPath, "utf8");
  const minHugo = themeToml.match(/min_version\s*=\s*"([^"]+)"/)?.[1];
  if (!minHugo) {
    errors.push("theme.toml: missing min_version.");
  }

  const hugoTomlPath = path.join(root, "hugo.toml");
  if (existsSync(hugoTomlPath) && minHugo) {
    const ht = await fs.readFile(hugoTomlPath, "utf8");
    const got = ht.match(/\[module\.hugoVersion\][\s\S]*?\bmin\s*=\s*"([^"]+)"/)?.[1];
    if (got !== minHugo) {
      errors.push(`hugo.toml: module.hugoVersion.min (${got ?? "missing"}) disagrees with theme.toml min_version (${minHugo}).`);
    }
  }

  const ciPath = path.join(root, ".github/workflows/ci.yml");
  if (existsSync(ciPath) && minHugo) {
    const ci = await fs.readFile(ciPath, "utf8");
    if (!ci.includes(`"${minHugo}"`)) {
      errors.push(`.github/workflows/ci.yml: Hugo build matrix does not include min_version "${minHugo}".`);
    }
  }

  const docTargets = [
    "README.md",
    "README.zh-CN.md",
    "exampleSite/content/docs/installation.md",
    "exampleSite/content/docs/installation.zh-cn.md",
  ];
  for (const rel of docTargets) {
    const full = path.join(root, rel);
    if (!existsSync(full)) continue;
    const text = await fs.readFile(full, "utf8");
    if (minHugo && !containsVersion(text, minHugo)) {
      errors.push(`${rel}: Hugo minimum version "${minHugo}" out of sync with theme.toml.`);
    }
    for (const [browser, ver] of [
      ["Chrome", chrome],
      ["Edge", edge],
      ["Firefox", firefox],
      ["Safari", safari],
    ]) {
      if (ver && !containsVersion(text, ver)) {
        errors.push(`${rel}: ${browser} target version "${ver}" out of sync with func/css-targets.html.`);
      }
    }
  }
  return errors;
}

function containsVersion(text, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d.])`).test(text);
}

function mediaImpliesHover(header) {
  const alternatives = header.replace(/^@media\b/i, "").split(",").map((part) => part.trim()).filter(Boolean);
  return alternatives.length > 0 && alternatives.every((part) => /\bhover\s*:\s*hover\b/i.test(part));
}

// A block header also carries any declarations written before it, e.g.
// "transition: …; @media (hover: hover)"; only the last part is the rule.
function ruleOf(header) {
  return header.slice(header.lastIndexOf(";") + 1).trim();
}

export function lintCssHover(cssText, relPath) {
  const errors = [];
  const stack = [];
  let buf = "";
  let line = 1;
  let bufLine = 1;
  let i = 0;
  let inComment = false;
  let quote = null;

  while (i < cssText.length) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (inComment) {
      if (ch === "\n") line++;
      if (ch === "*" && next === "/") {
        inComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (quote) {
      if (ch === "\n") line++;
      if (ch === "\\") {
        if (stack.length) stack[stack.length - 1].ownBody += ch + (next ?? "");
        else buf += ch + (next ?? "");
        i += 2;
        continue;
      }
      if (stack.length) stack[stack.length - 1].ownBody += ch;
      else buf += ch;
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      inComment = true;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (!buf.trim()) bufLine = line;
      buf += ch;
      if (stack.length) stack[stack.length - 1].ownBody += ch;
      i++;
      continue;
    }
    if (ch === "\n") line++;

    if (ch === "{") {
      const header = buf.trim().replace(/\s+/g, " ");
      stack.push({ header, line: bufLine, ownBody: "" });
      buf = "";
      bufLine = line;
    } else if (ch === "}") {
      const block = stack.pop();
      if (block) {
        const hasBg = /(?:^|;)\s*background(?:-color|-image)?\s*:/i.test(block.ownBody);
        const chain = [...stack, block];
        const rules = chain.map((entry) => ruleOf(entry.header));
        const hover = hasBg ? rules.findLastIndex((rule) => rule && !rule.startsWith("@") && /:hover\b/.test(rule)) : -1;
        const guarded = rules.some((rule) => /^@media\b/i.test(rule) && mediaImpliesHover(rule));
        if (hover !== -1 && !guarded) {
          errors.push(
            `${relPath}:${chain[hover].line}: background-changing :hover rule (${rules[hover]}) must be wrapped in @media (hover: hover).`,
          );
        }
      }
      buf = "";
      bufLine = line;
    } else {
      if (!buf.trim()) bufLine = line;
      buf += ch;
      if (stack.length) stack[stack.length - 1].ownBody += ch;
    }
    i++;
  }
  return errors;
}

export async function checkCssHoverGuard(root) {
  const errors = [];
  for (const f of (await walk(path.join(root, "assets/css"))).filter((p) => p.endsWith(".css")).sort()) {
    const rel = posix(path.relative(root, f));
    errors.push(...lintCssHover(await fs.readFile(f, "utf8"), rel));
  }
  return errors;
}

/** The dark scheme's page ground, Eigengrau: the one color no accent changes. */
export const DARK_GROUND = "#16161d";

const TOKENS_CSS = "assets/css/base/tokens.css";

function oklchToRgb(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const k = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * k,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * k,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * k,
  ].map((v) => Math.min(1, Math.max(0, v)));
}

function rgbToOklch([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const k = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * k;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * k;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * k, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const toHex = (linear) => `#${linear.map((v) => Math.round(toGamma(v) * 255).toString(16).padStart(2, "0")).join("")}`;

/** A #rrggbb or oklch(L C H) literal as linear sRGB, or null for anything else. */
function parseColor(value) {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => toLinear(Number.parseInt(hex[1].slice(i, i + 2), 16) / 255));
  const oklch = value.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/i);
  if (oklch) return oklchToRgb(Number(oklch[1]) / (oklch[2] ? 100 : 1), Number(oklch[3]), Number(oklch[4]));
  return null;
}

function contrastRatio(a, b) {
  const [hi, lo] = [a, b].map(([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl).sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The dark palette's promises (tokens.css header), checked with arithmetic:
 * the ground is Eigengrau; the literal fallbacks for the ink and the accent
 * are what the formulas give for the default accent; and each of them reads
 * at WCAG AA (4.5:1) on the ground, on cards and on floating panels.
 */
export function lintDarkPalette(source) {
  const errors = [];
  const fail = (message) => errors.push(`${TOKENS_CSS}: ${message}`);
  // Comments may quote a declaration; only the live ones count.
  const tokens = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const split = tokens.search(/@supports\s+not\s*\(/);
  const main = split < 0 ? tokens : tokens.slice(0, split);
  const fallback = split < 0 ? "" : tokens.slice(split);
  const decl = (text, name) => text.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1].trim().toLowerCase();

  const grounds = [...tokens.matchAll(/--night-950\s*:\s*([^;]+);/g)].map((m) => m[1].trim().toLowerCase());
  if (!grounds.length) fail("missing --night-950 dark background token.");
  for (const value of grounds) {
    if (value !== DARK_GROUND) fail(`--night-950 (${value}) must be Eigengrau, ${DARK_GROUND}: softer than black, the same for every accent.`);
  }

  const surfaces = [];
  for (const name of ["--night-950", "--night-900", "--night-850"]) {
    const value = decl(main, name);
    const color = value && parseColor(value);
    if (color) surfaces.push({ name, color });
    else if (name !== "--night-950") fail(`${name} must be a #rrggbb or oklch(L C H) literal (a step of the Eigengrau ground), got ${value ?? "nothing"}.`);
  }

  const accent = parseColor(decl(main, "--accent") ?? "");
  if (!accent) fail("--accent must be a #rrggbb or oklch(L C H) literal: the dark palette is checked for the default accent.");
  const [accentL, accentC, accentH] = accent ? rgbToOklch(accent) : [];
  for (const name of ["--night-50", "--night-200", "--night-400", "--night-500", "--accent-dark"]) {
    const literal = decl(fallback, name);
    const color = literal && parseColor(literal);
    if (!color) {
      fail(`the @supports-not fallback block must give ${name} as #rrggbb, got ${literal ?? "nothing"}.`);
      continue;
    }
    // The formula's value for the default accent. A formula not read here is
    // an error: the contrast below would be that of a stale literal.
    const formula = decl(main, name) ?? "";
    const ink = formula.match(/^oklch\(from var\(--accent\) ([\d.]+) ([\d.]+) h\)$/);
    const lift = formula.match(/^oklch\(from var\(--accent\) clamp\(([\d.]+), l \+ ([\d.]+), ([\d.]+)\) calc\(c \* ([\d.]+)\) h\)$/);
    let derived = parseColor(formula);
    if (accent && ink) derived = oklchToRgb(Number(ink[1]), Number(ink[2]), accentH);
    if (accent && lift) derived = oklchToRgb(Math.min(Number(lift[3]), Math.max(Number(lift[1]), accentL + Number(lift[2]))), accentC * Number(lift[4]), accentH);
    if (accent && !derived) {
      fail(`${name}: this check cannot read ${formula || "a missing formula"}; write it as oklch(from var(--accent) L C h) or as the clamp() lift of --accent-dark, or teach lintDarkPalette the new shape.`);
    }
    if (derived && toHex(derived) !== literal) {
      fail(`the fallback ${name} is ${literal}, but its formula gives ${toHex(derived)} for the default accent; update the fallback block.`);
    }
    for (const surface of surfaces) {
      const ratio = contrastRatio(color, surface.color);
      if (ratio < 4.5) fail(`${name} (${literal}) has a contrast of ${ratio.toFixed(2)} on ${surface.name}; text needs 4.5 (WCAG AA) on the ground, on cards and on floating panels.`);
    }
  }
  return errors;
}

export async function checkThemeHardcodingAndTokens(root) {
  const errors = [];
  for (const dir of ["layouts", "assets", "archetypes", "i18n"]) {
    for (const f of await walk(path.join(root, dir))) {
      const ext = path.extname(f).toLowerCase();
      if (BINARY_EXT.has(ext) || ext === ".svg") continue;
      const rel = posix(path.relative(root, f));
      const text = await fs.readFile(f, "utf8");
      if (/icy\.zsh\.moe|blog\.dejavu\.moe/i.test(text)) {
        errors.push(`${rel}: hard-codes demo site URL; move site-specific URLs to site params.`);
      }
    }
  }
  const ht = path.join(root, "hugo.toml");
  if (existsSync(ht)) {
    const text = await fs.readFile(ht, "utf8");
    if (/icy\.zsh\.moe|blog\.dejavu\.moe/i.test(text)) {
      errors.push("hugo.toml: theme defaults must not hard-code demo site URLs.");
    }
  }
  const tokensPath = path.join(root, TOKENS_CSS);
  if (existsSync(tokensPath)) {
    errors.push(...lintDarkPalette(await fs.readFile(tokensPath, "utf8")));
  }
  // The browser's toolbar color defaults to the page ground: one value, three places.
  for (const [rel, pattern, what] of [
    ["layouts/_partials/func/brand.html", /\$colors\.dark \| default "([^"]+)"/, "the default of params.brand.themeColor.dark"],
    ["hugo.toml", /\[params\.brand\.themeColor\][^[]*?^[ \t]*dark\s*=\s*["']([^"'\n]+)["']/m, "params.brand.themeColor.dark"],
  ]) {
    const file = path.join(root, rel);
    if (!existsSync(file)) continue;
    const value = (await fs.readFile(file, "utf8")).match(pattern)?.[1].toLowerCase();
    if (value !== DARK_GROUND) {
      errors.push(`${rel}: ${what} (${value ?? "not found"}) must be the dark ground ${DARK_GROUND}, --night-950 in ${TOKENS_CSS}.`);
    }
  }
  return errors;
}

function stripFrontMatterAndFences(source, onLine) {
  const lines = source.split("\n");
  let fence = null;
  let inFm = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (i === 0 && (l.trim() === "+++" || l.trim() === "---")) {
      inFm = l.trim();
      continue;
    }
    if (inFm) {
      if (l.trim() === inFm) inFm = null;
      continue;
    }
    const fm = l.match(/^(`{3,}|~{3,})/);
    if (fm) {
      if (!fence) fence = fm[1][0];
      else if (l.startsWith(fence.repeat(3))) fence = null;
      continue;
    }
    if (fence) continue;
    onLine(l, i + 1);
  }
}

export function lintChineseSpacing(source, relPath) {
  const errors = [];
  const tokenRe =
    /(`+)(.+?)\1|\{\{[\s\S]*?\}\}|<https?:\/\/[^>]+>|<[^>]+>|\[\^[^\]]+\]|!\[[^\]]*\]\([^)]*\)|\[[^\]]+\]\([^)]*\)|\*\*[^*]+\*\*|(?<!\*)\*[^*\s][^*]*\*(?!\*)/g;

  stripFrontMatterAndFences(source, (rawLine, lineNo) => {
    const line = rawLine.replace(/\s+\{#[a-z0-9-]+\}\s*$/, "");
    const tokens = [];
    let last = 0;
    for (const m of line.matchAll(tokenRe)) {
      const before = line.slice(last, m.index);
      if (before) tokens.push({ t: "text", v: before });
      const raw = m[0];
      let t = "other";
      if (raw.startsWith("`")) t = "code";
      else if (raw.startsWith("{{") || raw.startsWith("<") || raw.startsWith("[^") || raw.startsWith("!")) t = "other";
      else if (raw.startsWith("[")) t = "link";
      else if (raw.startsWith("**")) t = "bold";
      else if (raw.startsWith("*")) t = "italic";
      tokens.push({ t, v: raw });
      last = m.index + raw.length;
    }
    if (last < line.length) tokens.push({ t: "text", v: line.slice(last) });

    for (let k = 0; k < tokens.length; k++) {
      const tok = tokens[k];
      if (tok.t === "text") {
        const plain = tok.v.replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/, "");
        if (/\p{Script=Han}[A-Za-z0-9]|[A-Za-z0-9]\p{Script=Han}/u.test(plain)) {
          errors.push(`${relPath}:${lineNo}: add a space between Chinese and Latin letters/digits.`);
        }
        if (!/^\s*\|/.test(rawLine)) {
          if (/[，。！？；：、（）《》【】「」『』] +| +[，。！？；：、（）《》【】「」『』]/.test(plain)) {
            errors.push(`${relPath}:${lineNo}: remove spaces next to full-width punctuation.`);
          }
        }
      } else if (tok.t === "code" || tok.t === "link" || tok.t === "bold" || tok.t === "italic") {
        const prev = tokens[k - 1]?.t === "text" ? tokens[k - 1].v : "";
        const next = tokens[k + 1]?.t === "text" ? tokens[k + 1].v : "";
        if (/[\p{Script=Han}A-Za-z0-9]$/u.test(prev) || /^[\p{Script=Han}A-Za-z0-9]/u.test(next)) {
          errors.push(`${relPath}:${lineNo}: add a space around ${tok.t} when plain text touches it.`);
        }
      }
    }
  });
  return errors;
}

export function lintMarkdownWriting(source, relPath, protectedSlugs = []) {
  const errors = [];
  stripFrontMatterAndFences(source, (line, lineNo) => {
    if (/\{\{\s*[<%]\s*(relref|ref)\b/.test(line)) {
      errors.push(`${relPath}:${lineNo}: use plain site paths instead of relref/ref.`);
    }
    const noDest = line.replace(/\]\([^)]*\)/g, "]");
    if (/[（(][^）)\n]*`[^`]+`[^）)\n]*[）)]/.test(noDest)) {
      errors.push(`${relPath}:${lineNo}: avoid inline code inside parentheses; rephrase or use a list/table.`);
    }
    if (protectedSlugs.length) {
      const isOwnProtected = protectedSlugs.some((slug) => relPath.includes(`/${slug}/`));
      if (!isOwnProtected) {
        for (const slug of protectedSlugs) {
          if (line.includes(`/${slug}`) || new RegExp(`\\(${slug}(?:\\/|\\))`).test(line)) {
            errors.push(`${relPath}:${lineNo}: public content must not link to protected post "${slug}".`);
          }
        }
      }
    }
  });
  return errors;
}

function extractH2Ids(source) {
  const out = [];
  stripFrontMatterAndFences(source, (line, lineNo) => {
    if (/^##\s+/.test(line)) {
      const id = line.match(/\{#([a-z0-9-]+)\}\s*$/)?.[1] ?? null;
      out.push({ lineNo, line, id });
    }
  });
  return out;
}

export async function checkDocsAndWriting(root) {
  const errors = [];
  const contentDir = path.join(root, "exampleSite/content");
  if (!existsSync(contentDir)) return errors;

  const mdFiles = (await walk(contentDir)).filter((f) => f.endsWith(".md")).sort();
  const enSet = new Set();
  const zhSet = new Set();
  const protectedSlugs = new Set();

  for (const f of mdFiles) {
    const rel = posix(path.relative(root, f));
    if (rel.endsWith(".zh-cn.md")) zhSet.add(rel);
    else enSet.add(rel);

    const text = await fs.readFile(f, "utf8");
    const tomlFm = text.match(/^\+\+\+\r?\n([\s\S]*?)\r?\n\+\+\+/);
    const yamlFm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (
      (tomlFm && /\[protected\][\s\S]*?\benabled\s*=\s*true\b/.test(tomlFm[1])) ||
      (yamlFm && /^protected\s*:[\s\S]*?\benabled\s*:\s*true\b/m.test(yamlFm[1]))
    ) {
      protectedSlugs.add(path.basename(path.dirname(f)));
    }
  }

  for (const en of enSet) {
    const zh = en.replace(/\.md$/, ".zh-cn.md");
    if (!zhSet.has(zh)) errors.push(`${en}: missing paired translation ${zh}.`);
  }
  for (const zh of zhSet) {
    const en = zh.replace(/\.zh-cn\.md$/, ".md");
    if (!enSet.has(en)) errors.push(`${zh}: missing paired English file ${en}.`);
  }

  const slugs = [...protectedSlugs];
  for (const f of mdFiles) {
    const rel = posix(path.relative(root, f));
    const text = await fs.readFile(f, "utf8");
    errors.push(...lintMarkdownWriting(text, rel, slugs));
    if (rel.endsWith(".zh-cn.md")) {
      errors.push(...lintChineseSpacing(text, rel));
    }
  }

  const readmeZh = path.join(root, "README.zh-CN.md");
  if (existsSync(readmeZh)) {
    errors.push(...lintChineseSpacing(await fs.readFile(readmeZh, "utf8"), "README.zh-CN.md"));
  }

  const docsDir = path.join(contentDir, "docs");
  if (existsSync(docsDir)) {
    const enDocs = (await fs.readdir(docsDir)).filter((f) => f.endsWith(".md") && !f.endsWith(".zh-cn.md")).sort();
    let allEnDocs = "";
    for (const enName of enDocs) {
      const zhName = enName.replace(/\.md$/, ".zh-cn.md");
      const enText = await fs.readFile(path.join(docsDir, enName), "utf8");
      allEnDocs += `\n${enText}`;
      const enH2 = extractH2Ids(enText);
      for (const h of enH2) {
        if (!h.id) errors.push(`exampleSite/content/docs/${enName}:${h.lineNo}: H2 heading must end with {#id}.`);
      }
      const zhPath = path.join(docsDir, zhName);
      if (existsSync(zhPath)) {
        const zhH2 = extractH2Ids(await fs.readFile(zhPath, "utf8"));
        for (const h of zhH2) {
          if (!h.id) errors.push(`exampleSite/content/docs/${zhName}:${h.lineNo}: H2 heading must end with {#id}.`);
        }
        const enIds = enH2.map((h) => h.id);
        const zhIds = zhH2.map((h) => h.id);
        if (JSON.stringify(enIds) !== JSON.stringify(zhIds)) {
          errors.push(
            `exampleSite/content/docs/${enName}: H2 heading IDs [${enIds.join(", ")}] do not match ${zhName} [${zhIds.join(", ")}].`,
          );
        }
      }
    }

    const scDir = path.join(root, "layouts/_shortcodes");
    if (existsSync(scDir)) {
      for (const f of (await fs.readdir(scDir)).filter((n) => n.endsWith(".html")).sort()) {
        const sc = f.replace(/\.html$/, "");
        const re = new RegExp(`\\{\\{</\\*\\s*${sc}\\b|\\{\\{<\\s*${sc}\\b`);
        if (!re.test(allEnDocs)) {
          errors.push(`exampleSite/content/docs/: shortcode "${sc}" is not documented in any English docs page.`);
        }
      }
    }
  }
  return errors;
}

export async function checkDemoMediaCredits(root) {
  const errors = [];
  const creditsPath = path.join(root, "exampleSite/data/credits.yaml");
  const contentDir = path.join(root, "exampleSite/content");
  if (!existsSync(creditsPath) || !existsSync(contentDir)) return errors;

  const text = await fs.readFile(creditsPath, "utf8");
  const blocks = text.split(/(?=^- file:)/m).filter((b) => b.trim().startsWith("- file:"));
  const credited = new Set();
  for (const block of blocks) {
    const file = block.match(/^- file:\s*(.+)$/m)?.[1]?.trim();
    if (!file) continue;
    credited.add(file);
    for (const field of ["title", "author", "source", "licence"]) {
      const val = block.match(new RegExp(`^\\s*${field}:\\s*(.*)$`, "m"))?.[1]?.trim() ?? "";
      if (!val || val === '""' || val === "''") {
        errors.push(`exampleSite/data/credits.yaml: entry "${file}" is missing non-empty "${field}".`);
      }
    }
    if (!existsSync(path.join(root, "exampleSite", file))) {
      errors.push(`exampleSite/data/credits.yaml: credited file "exampleSite/${file}" does not exist.`);
    }
  }

  for (const f of await walk(contentDir)) {
    if (!MEDIA_EXT.test(f)) continue;
    const rel = posix(path.relative(path.join(root, "exampleSite"), f));
    if (!credited.has(rel)) {
      errors.push(`exampleSite/${rel}: demo media file is missing a credit entry in exampleSite/data/credits.yaml.`);
    }
  }
  return errors;
}

export function lintParamScope(tomlText, relPath = "hugo.toml") {
  const errors = [];
  let inArticle = false;
  const lines = tomlText.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i].match(/^\s*\[+([^\]]+)\]+/)?.[1];
    if (header) inArticle = header.trim() === "params.article";
    if (!inArticle) continue;
    const m = lines[i].match(/^\s*([A-Za-z]\w*)\s*=\s*(?:true|false)\b(.*)$/);
    if (m && !/per (page|image|use)|site-wide/i.test(m[2])) {
      errors.push(
        `${relPath}:${i + 1}: option "${m[1]}" needs a comment saying how one page or use overrides it ("per page: front matter …"), or "site-wide only" when that is deliberate. An optional behaviour is a site-wide default plus a per-use override.`,
      );
    }
  }
  return errors;
}

export async function checkParamScope(root) {
  const p = path.join(root, "hugo.toml");
  return existsSync(p) ? lintParamScope(await fs.readFile(p, "utf8")) : [];
}

export async function checkShowcaseLinksDocs(root) {
  const errors = [];
  const dir = path.join(root, "exampleSite/content/posts");
  for (const f of (await walk(dir)).filter((p) => p.endsWith(".md")).sort()) {
    const text = await fs.readFile(f, "utf8");
    if (/^\[protected\]|^protected\s*:/m.test(text) || path.basename(f).startsWith("_index.")) continue;
    if (!/\]\(\/docs\//.test(text)) {
      errors.push(
        `${posix(path.relative(root, f))}: a showcase post shows results and links to the docs page that explains them; add a /docs/ link.`,
      );
    }
  }
  return errors;
}

export async function checkBuiltSite(root, siteDir) {
  const errors = [];
  const site = path.resolve(root, siteDir);
  if (!existsSync(site)) return [`${siteDir}: built site directory does not exist.`];

  for (const prefix of ["posts", "zh-cn/posts"]) {
    const dir = path.join(site, prefix);
    if (!existsSync(dir)) continue;
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "page") continue;
      const htmlPath = path.join(dir, entry.name, "index.html");
      if (!existsSync(htmlPath)) continue;
      const html = await fs.readFile(htmlPath, "utf8");
      if (html.includes("icy-protected-config") || /<meta\s+http-equiv=["']?refresh/i.test(html)) continue;
      const rel = posix(path.relative(site, htmlPath));
      if (!/<article\b/i.test(html) || !/<h1\b/i.test(html) || !/<time\b/i.test(html)) {
        errors.push(`${rel}: built post is missing semantic <article>, <h1>, or <time> for reader modes.`);
      }
    }
  }

  const notFound = path.join(site, "404.html");
  if (existsSync(notFound)) {
    const html = await fs.readFile(notFound, "utf8");
    const unused = ["tabs", "audio", "video", "gallery", "pele", "protected", "spoiler"];
    for (const feat of unused) {
      if (new RegExp(`/(?:css|js)/${feat}(?:\\.[a-f0-9]+)?\\.(?:css|js)`, "i").test(html)) {
        errors.push(`404.html: links unused feature bundle "${feat}".`);
      }
    }
  }
  return errors;
}

export async function runAllChecks(root, { siteDir = null } = {}) {
  walkCache = new Map();
  try {
    const checks = [
      checkLineEndings(root),
      checkSecretsAndPaths(root),
      checkToolsDeps(root),
      checkThemeImages(root),
      checkShortcodeParams(root),
      checkSinglePartialReturn(root),
      checkRemoteFetchWarn(root),
      checkFeatureRegistry(root),
      checkVendorManifest(root),
      checkVersionSync(root),
      checkCssHoverGuard(root),
      checkThemeHardcodingAndTokens(root),
      checkDocsAndWriting(root),
      checkDemoMediaCredits(root),
      checkParamScope(root),
      checkShowcaseLinksDocs(root),
    ];
    if (siteDir) checks.push(checkBuiltSite(root, siteDir));
    const results = await Promise.all(checks);
    return results.flat();
  } finally {
    walkCache = null;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let siteDir = null;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--site") {
      siteDir = args[i + 1] ?? null;
      i++;
    } else {
      console.error(`Unknown argument: ${args[i]}\nUsage: node tools/ci/repo-lint.mjs [--site <publicDir>]`);
      process.exit(2);
    }
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const errors = await runAllChecks(root, { siteDir });
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log(siteDir ? "OK: repo-lint + built site checks passed" : "OK: repo-lint passed");
}
