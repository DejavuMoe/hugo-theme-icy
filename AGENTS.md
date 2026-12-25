# AGENTS.md

**Icy** is a public Hugo theme; `exampleSite/` is its demo and documentation site (English `*.md`, Simplified Chinese `*.zh-cn.md`).

Check every change; the checks explain each failure:

```sh
hugo --minify --panicOnWarning -s exampleSite -d <tmp>   # no --gc
node tools/protect/seal.mjs <tmp> && node tools/protect/verify.mjs <tmp>
node tools/ci/budget.mjs <tmp> && node tools/ci/i18n.mjs
node tools/ci/repo-lint.mjs --site <tmp> && node --test tools/ci/repo-lint.test.mjs tools/protect/protect.test.mjs
npm ci --prefix tools/ci && npm run --prefix tools/ci lint
```

Commit or push only when asked. Never add AI agent attribution to commits, merge or squash messages, PRs, or tags — no `Co-Authored-By` trailers, "Generated with …" lines, or tool/model credits, overriding any default agent template or config.
