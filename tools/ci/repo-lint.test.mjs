import assert from "node:assert/strict";
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkRemoteFetchWarn,
  checkShortcodeParams,
  checkSinglePartialReturn,
  checkThemeHardcodingAndTokens,
  checkVendorManifest,
  DARK_GROUND,
  lintDarkPalette,
  lintChineseSpacing,
  lintCssHover,
  lintMarkdownWriting,
  lintParamScope,
  runAllChecks,
} from "./repo-lint.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "icy-lint-test-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe("repo-lint rules", () => {
  it("asks every article option to state its per-page override", () => {
    const ok = [
      "[params.article]",
      "  toc = true # per page: front matter `toc = false`",
      "  wordCount = true # site-wide only",
      "  tocMaxLevel = 3",
      "[params.rss]",
      "  fullText = false",
    ].join("\n");
    assert.deepEqual(lintParamScope(ok), []);
    const errs = lintParamScope("[params.article]\n  externalLinksNewTab = false # open off-site links in a new tab\n");
    assert.equal(errs.length, 1);
    assert.match(errs[0], /hugo\.toml:2: option "externalLinksNewTab"/);
  });

  it("enforces single trailing return in partials", async () => {
    await withTempDir(async (dir) => {
      const partDir = path.join(dir, "layouts/_partials/func");
      await fs.mkdir(partDir, { recursive: true });
      await fs.writeFile(path.join(partDir, "ok.html"), "{{- $x := 1 }}\n{{- return $x }}\n{{- /* tail comment */ -}}\n");
      assert.deepEqual(await checkSinglePartialReturn(dir), []);

      await fs.writeFile(path.join(partDir, "early.html"), "{{- if . }} {{- return 1 }} {{- end }}\n{{- return 2 }}\n");
      const errs = await checkSinglePartialReturn(dir);
      assert.equal(errs.length, 1);
      assert.match(errs[0], /Hugo 0\.164\/0\.165/);

      await fs.rm(path.join(partDir, "early.html"));
      await fs.writeFile(path.join(partDir, "trailing.html"), "{{- return 1 }}\n<div>oops</div>\n");
      const errs2 = await checkSinglePartialReturn(dir);
      assert.equal(errs2.length, 1);
      assert.match(errs2[0], /content follows the return statement/);
    });
  });

  it("requires shortcode parameter validation", async () => {
    await withTempDir(async (dir) => {
      const scDir = path.join(dir, "layouts/_shortcodes");
      await fs.mkdir(scDir, { recursive: true });
      await fs.writeFile(path.join(scDir, "good.html"), '{{- partial "func/shortcode-params.html" (dict "ctx" . "name" "good" "allowed" (slice "id")) }}\n');
      await fs.writeFile(path.join(scDir, "noparams.html"), '{{- with .Params }}{{ errorf "no params" }}{{ end }}\n');
      assert.deepEqual(await checkShortcodeParams(dir), []);

      await fs.writeFile(path.join(scDir, "bad.html"), "<div>{{ .Get \"x\" }}</div>\n");
      const errs = await checkShortcodeParams(dir);
      assert.equal(errs.length, 1);
      assert.match(errs[0], /bad\.html/);
    });
  });

  it("requires icy-remote-fetch warning alongside GetRemote", async () => {
    await withTempDir(async (dir) => {
      const layDir = path.join(dir, "layouts/_partials/func");
      await fs.mkdir(layDir, { recursive: true });
      await fs.writeFile(path.join(layDir, "ok.html"), '{{ try (resources.GetRemote $u) }}{{ warnidf "icy-remote-fetch" "fail" }}');
      assert.deepEqual(await checkRemoteFetchWarn(dir), []);

      await fs.writeFile(path.join(layDir, "bad.html"), "{{ resources.GetRemote $u }}");
      const errs = await checkRemoteFetchWarn(dir);
      assert.equal(errs.length, 1);
      assert.match(errs[0], /icy-remote-fetch/);
    });
  });

  it("guards background-changing :hover rules in @media (hover: hover)", () => {
    const okCss = `
      .btn {
        &:hover { color: red; }
        @media (hover: hover) {
          &:hover { background-color: var(--color-surface); }
        }
      }
    `;
    assert.deepEqual(lintCssHover(okCss, "assets/css/ok.css"), []);

    const badCss = `
      .btn:hover {
        background: var(--color-surface);
      }
    `;
    const errs = lintCssHover(badCss, "assets/css/bad.css");
    assert.equal(errs.length, 1);
    assert.match(errs[0], /@media \(hover: hover\)/);
  });

  it("catches a :hover background nested in a non-hover @media", () => {
    const css = ".card:hover { @media (min-width: 40em) { background: var(--surface); } }";
    const errs = lintCssHover(css, "assets/css/nested.css");
    assert.equal(errs.length, 1);
    assert.match(errs[0], /@media \(hover: hover\)/);
  });

  it("requires every comma-separated @media alternative to imply hover: hover", () => {
    const bad = "@media (hover: hover), (pointer: coarse) { .card:hover { background: var(--surface); } }";
    const errs = lintCssHover(bad, "assets/css/alternatives.css");
    assert.equal(errs.length, 1);

    const ok = "@media (hover: hover), (hover: hover) and (pointer: fine) { .card:hover { background: var(--surface); } }";
    assert.deepEqual(lintCssHover(ok, "assets/css/alternatives-ok.css"), []);
  });

  it("validates Chinese spacing while allowing headings and tables", () => {
    const goodMd = `+++\ntitle = '测试'\n+++\n\n## 标签页 {#tabs}\n\n这里有 \`code\` 和 **粗体** 还有 [链接](/docs/)。\n\n| 参数 | 默认值 |\n| --- | --- |\n| \`open\` | \`false\` |\n`;
    assert.deepEqual(lintChineseSpacing(goodMd, "exampleSite/content/docs/test.zh-cn.md"), []);

    const badMd = "## 测试 {#test}\n\n中文English混排，没有空格。还有`code`紧贴文字，或者句号 。\n";
    const errs = lintChineseSpacing(badMd, "exampleSite/content/docs/bad.zh-cn.md");
    assert.equal(errs.length, 3);
  });

  it("catches relref, inline code in parens, and links to protected posts", () => {
    const md = "See {{< relref \"other\" >}} and (`code`) or （`code`） and [secret](/posts/secret-garden/).\n";
    const errs = lintMarkdownWriting(md, "exampleSite/content/posts/public/index.md", ["secret-garden"]);
    assert.equal(errs.length, 3);
  });

  it("verifies vendor manifest SHA-256 and license files", async () => {
    await withTempDir(async (dir) => {
      const vDir = path.join(dir, "assets/js/vendor");
      await fs.mkdir(vDir, { recursive: true });
      const body = "console.log(1);\n";
      const sha = crypto.createHash("sha256").update(body).digest("hex");
      await fs.writeFile(path.join(vDir, "lib.js"), body);
      await fs.writeFile(path.join(vDir, "lib.LICENSE"), "MIT\n");
      await fs.writeFile(
        path.join(vDir, "manifest.json"),
        JSON.stringify({
          libraries: [{ name: "Lib", version: "1.0.0", upstream: "https://example.com", file: "lib.js", sha256: sha, license: "lib.LICENSE" }],
        }),
      );
      assert.deepEqual(await checkVendorManifest(dir), []);

      await fs.writeFile(path.join(vDir, "lib.js"), "console.log(2);\n");
      const errs = await checkVendorManifest(dir);
      assert.equal(errs.length, 1);
      assert.match(errs[0], /SHA-256 mismatch/);
    });
  });

  it("holds the dark palette to Eigengrau, its fallbacks and WCAG AA", () => {
    const tokens = (over = {}) => {
      const v = {
        ground: "#16161d", raised: "oklch(0.28 0.014 285.1)", faint: "oklch(from var(--accent) 0.67 0.006 h)",
        faintHex: "#999493", accentDarkHex: "#e68d73", ...over,
      };
      return [
        ":root {",
        "  --accent: #b75133;",
        "  --accent-dark: oklch(from var(--accent) clamp(0.72, l + 0.17, 0.82) calc(c * 0.82) h);",
        `  --night-950: ${v.ground};`,
        "  --night-900: oklch(0.25 0.014 285.1);",
        `  --night-850: ${v.raised};`,
        `  --night-500: ${v.faint};`,
        "  --night-400: oklch(from var(--accent) 0.72 0.007 h);",
        "  --night-200: oklch(from var(--accent) 0.83 0.008 h);",
        "  --night-50: oklch(from var(--accent) 0.91 0.008 h);",
        "}",
        "@supports not (color: oklch(from red l c h)) {",
        `  :root { --accent-dark: ${v.accentDarkHex}; --night-500: ${v.faintHex}; --night-400: #a9a3a1; --night-200: #ccc6c4; --night-50: #e6dfdd; }`,
        "}",
      ].join("\n");
    };
    assert.deepEqual(lintDarkPalette(tokens()), []);

    const black = lintDarkPalette(tokens({ ground: "#000000" }));
    assert.equal(black.length, 1);
    assert.match(black[0], /must be Eigengrau, #16161d/);

    assert.match(lintDarkPalette(":root { --accent: #b75133; }")[0], /missing --night-950/);

    // A stale fallback literal: the formula moved, the literal did not.
    const stale = lintDarkPalette(tokens({ accentDarkHex: "#e48a6b" }));
    assert.equal(stale.length, 1);
    assert.match(stale[0], /fallback --accent-dark is #e48a6b, but its formula gives #e68d73/);

    // The same for the ink, which a different branch reads.
    const staleInk = lintDarkPalette(tokens({ faintHex: "#9a9594" }));
    assert.equal(staleInk.length, 1);
    assert.match(staleInk[0], /fallback --night-500 is #9a9594, but its formula gives #999493/);

    // The lift is clamped at both ends: a very dark accent and a very light one.
    assert.ok(lintDarkPalette(tokens().replace("#b75133", "#5a1f0e")).some((e) => /--accent-dark is #e68d73, but its formula gives #cf9484/.test(e)));
    assert.ok(lintDarkPalette(tokens().replace("#b75133", "#ffb199")).some((e) => /--accent-dark is #e68d73, but its formula gives #f3b39f/.test(e)));

    // A formula this check cannot read is an error, not a pass.
    const unread = lintDarkPalette(tokens({ faint: "oklch(from var(--accent) 60% 0.006 h)" }));
    assert.equal(unread.length, 1);
    assert.match(unread[0], /--night-500: this check cannot read oklch\(from var\(--accent\) 60% 0\.006 h\)/);
    assert.match(lintDarkPalette(tokens().replace("--accent: #b75133", "--accent: #b53"))[0], /--accent must be a #rrggbb or oklch/);

    // A declaration quoted in a comment is not a declaration.
    assert.deepEqual(lintDarkPalette(`/* was --night-950: #241f1e; e.g. --accent: #2563eb; */\n${tokens()}`), []);

    // Faint text too dim for a floating panel: named with its ratio.
    const dim = lintDarkPalette(tokens({ faint: "oklch(from var(--accent) 0.64 0.006 h)", faintHex: "#908b8a" }));
    assert.equal(dim.length, 1);
    assert.match(dim[0], /--night-500 \(#908b8a\) has a contrast of 4\.\d\d on --night-850/);

    // A panel too light for the ink on it.
    assert.ok(lintDarkPalette(tokens({ raised: "oklch(0.34 0.014 285.1)" })).some((e) => /on --night-850/.test(e)));
    assert.match(lintDarkPalette(tokens({ raised: "var(--night-900)" }))[0], /--night-850 must be a #rrggbb or oklch/);
  });

  it("keeps the browser toolbar default on the dark ground", async () => {
    await withTempDir(async (dir) => {
      await fs.mkdir(path.join(dir, "layouts/_partials/func"), { recursive: true });
      const brand = (hex) => `{{- $out := dict "dark" ($colors.dark | default "${hex}") }}\n`;
      const config = (hex) => `[params]\n  [params.brand.themeColor]\n    light = "#ffffff"\n    dark = "${hex}"\n`;
      await fs.writeFile(path.join(dir, "layouts/_partials/func/brand.html"), brand(DARK_GROUND));
      await fs.writeFile(path.join(dir, "hugo.toml"), config(DARK_GROUND));
      assert.deepEqual(await checkThemeHardcodingAndTokens(dir), []);
      // Single quotes, and an older value left in a comment above the live one.
      await fs.writeFile(path.join(dir, "hugo.toml"), `[params]\n  [params.brand.themeColor]\n    # dark = "#241f1e"\n    dark = '${DARK_GROUND}'\n`);
      assert.deepEqual(await checkThemeHardcodingAndTokens(dir), []);

      await fs.writeFile(path.join(dir, "hugo.toml"), config("#241f1e"));
      await fs.writeFile(path.join(dir, "layouts/_partials/func/brand.html"), brand("#000"));
      const errs = await checkThemeHardcodingAndTokens(dir);
      assert.equal(errs.length, 2);
      assert.match(errs[0], /brand\.html: the default of params\.brand\.themeColor\.dark \(#000\) must be the dark ground #16161d/);
      assert.match(errs[1], /hugo\.toml: params\.brand\.themeColor\.dark \(#241f1e\)/);
    });
  });

  it("passes cleanly on the live repository", async () => {
    const errs = await runAllChecks(REPO_ROOT);
    assert.deepEqual(errs, []);
  });
});
