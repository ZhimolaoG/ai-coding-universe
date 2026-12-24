---
name: acu-release
description: "【仅用户显式调用】本仓库专用的一键发布（/acu-release）：跑完整检查，提交并推送当前改动，创建并自动合并 GitHub PR，升版本、打 tag，等待 Publish to npm 并核对 npm latest。"
disable-model-invocation: true
---

# /acu-release：本仓库的一键发布

仅当用户显式输入 `/acu-release` 时执行。只服务 `ZhimolaoG/ai-coding-universe` 这个仓库；它不是 ACU 产品的入口技能，不随 npm 包发布。用户已经把整条发布链交给你：一次调用做完，不逐步确认，不要让他盯着。只有无法继续的失败才停下来报告。

## 发布线

```text
npm run ci
  → 升版本 + 同步当前版本文案
  → commit + push 发布分支
  → 创建 PR → 等 CI → merge 到 main
  → 打 tag vX.Y.Z
  → Publish to npm（verify → publish）
  → 核对 registry 的 dist-tags.latest
```

- 仓库：`origin` → `https://github.com/ZhimolaoG/ai-coding-universe.git`；默认分支 `main`；npm 包 `ai-coding-universe`。
- 发布成功的判据：PR 已合并、`main` 上有 tag `vX.Y.Z`、该 tag 触发的 `Publish to npm` run 结论为 success、`https://registry.npmjs.org/ai-coding-universe` 的 `dist-tags.latest` 是 `X.Y.Z`。
- 任何一步失败：停下，给失败步骤、原始报错与链接；不要 force push、不要绕过失败检查、不要覆盖 npm 已发布版本、不要泄露 token。

## 已知环境

- `gh` CLI 在本机通常不可用，`github.com:443` 的 git 直连可能超时；`api.github.com` 可达。推送、PR、tag 与轮询用 GitHub REST API 兜底：见 `references/github-api.md`。
- GitHub 凭据用 `git credential fill`（`protocol=https`、`host=github.com`）取得，只留在环境变量里，绝不回显或写进文件。受限沙箱里它可能报 `sh.exe … couldn't create signal pipe`，此时申请提权重试该命令。
- `npm run ci` 里的 `check:pack` 可能因为 npm cache 权限失败；可把 `npm_config_cache` 指到仓库内临时目录，跑完删除。

## 步骤

### 1. 确认起点与要发布的内容

- 在仓库根运行：`git status --short`、`git branch --show-current`、`git log --oneline -5`、`git remote -v`。
- 读 `docs/releasing.md`、`package.json`、`.github/workflows/publish-npm.yml` 确认流程没有变。
- 工作区没有改动、当前分支也没有领先 `main` 的提交：停下，说明没有可发布的内容。
- 记下原始分支；最终新分支叫 `release/<新版本>`。

### 2. 本地检查

运行 `npm run ci`，必须全绿。失败就停下报告；不发布。

### 3. 选版本并同步

- 读当前 `package.json` 的 version，再读 `https://registry.npmjs.org/ai-coding-universe` 的 `versions` 与 `dist-tags.latest`。
- 用户用参数给了版本就用它；否则升下一个 patch：`npm version patch --no-git-tag-version`（0.1.1 → 0.1.2）。
- 用 `git grep -n "<旧版本>"` 找出**当前版本**的引用并改成新版本，至少：`README.md` 开头、`docs/releasing.md` 的当前状态/命令示例/当前版本号、`site/index.md`、`site/guide/cli.md` 的 `--version` 示例、`tests/check-pack.test.mjs`、`tests/release-config.test.mjs`；`package.json` 与 `package-lock.json` 由 `npm version` 改。
- 保留历史表述（例如 `第一版（0.1.0）`、`site/guide/scope.md` 的 0.1.0、`docs/adr` 与 `.scratch` 里的历史）。改完再跑 `npm run ci`。
- 若 npm 上已有目标版本：停下，不重复发布。

### 4. 提交与推送

- 从当前 HEAD 切新分支：`git switch -c release/<新版本>`。
- 只暂存要发布的文件（不要 `git add -A` 扫进临时文件）。先提交现有改动（按内容写中文 message：`feat:` / `fix:` 等），再提交版本改动：`chore: 将版本升到 X.Y.Z 并同步文档与测试`。
- 推送到 GitHub：`git push -u origin release/<新版本>`。若超时或用不了 `gh`：按 `references/github-api.md` 的 Git Data API 方法创建同名远端分支；**远端 SHA 必须等于本地 HEAD** 才能继续。
- 记录本地 HEAD SHA。

### 5. 创建 PR、等 CI、合并

- 创建指向 `main` 的 PR（`gh pr create` 或 API `POST /pulls`），记录 PR 号与 URL。标题用中文概述本次发布（若只有版本提交，用 `chore: 发布 vX.Y.Z` 之类）。正文用 `## Summary` / `## Evidence`（Before/After）/ `## Merge Danger`（Door、Blast Radius）。
- 等 PR 的检查结束并全部通过；用 `gh pr checks --watch` 或 API 看 check-runs 与 workflow runs，轮询到完成为止，不要问用户“要不要等”。
- 全部通过后合并到 `main`（`gh pr merge --merge` 或 API `PUT /pulls/{n}/merge`，使用 merge commit，**不要** squash/rebase）。确认 merged 为 true，记下 `merge_commit_sha`（也是新的 main SHA）。
- 检查失败或有冲突：停下，给 PR 与失败 run 的链接，不继续打 tag。

### 6. tag 与发布

- 在合并后的 main SHA 上创建 tag `vX.Y.Z`：`git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z`；git 不通时用 API `POST /git/refs`（ref=`refs/tags/vX.Y.Z`，sha=main SHA）。tag 只创建一次。
- 等该 tag 触发的 `Publish to npm`（`.github/workflows/publish-npm.yml`）run 完成：从 `GET /actions/runs?per_page=20` 找到 `head_branch == "vX.Y.Z"` 的 run，每 10–20 秒查一次 `GET /actions/runs/{id}`，直到 `status == completed`；必须 `conclusion == success`。
- 然后轮询 `https://registry.npmjs.org/ai-coding-universe` 直到 `dist-tags.latest === X.Y.Z`（可能要几十秒到几分钟）。如果 registry 一直不变而 run 是 success：很可能是 npm 的 **Staged Publishing** 正在等维护者去 npmjs.com → Staged Packages 点 2FA 的 Approve；明确告诉用户要点哪里，不要把注册表未更新当成成功。
- 失败：报告 run URL、失败 job/step 与报错原文；不要用同一个版本重试 npm publish。若要重发，回到第 3 步升一个新版本并重新走 PR 流程。

### 7. 汇报

用简短中文摘要结束：新版本号、PR URL、合并后的 main SHA、tag、Publish to npm run URL 与结论、npm `latest` 核对结果；若需要去 npmjs 做 2FA Approve，明确写出。结束时不再追问。
