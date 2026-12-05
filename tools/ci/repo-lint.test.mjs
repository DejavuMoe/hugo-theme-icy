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
  checkVendorManifest,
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

  it("passes cleanly on the live repository", async () => {
    const errs = await runAllChecks(REPO_ROOT);
    assert.deepEqual(errs, []);
  });
});
