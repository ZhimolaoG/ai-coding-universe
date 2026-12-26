---
name: acu-release
description: "【仅用户显式调用】/acu-release 本仓库的一键发布：本地并行预检、升版本、GitHub API 推送并创建 PR、等待 CI、merge、打 tag、等待 npm 发布并核对 latest。"
disable-model-invocation: true
license: MIT
---

# /acu-release：本仓库的一键发布

仅当用户显式输入 `/acu-release` 时执行。只服务 `ZhimolaoG/ai-coding-universe`；不是 ACU 产品入口技能，不随 npm 包发布。用户已把整条发布线交给本次调用：不要逐步确认；只有无法继续的失败才停下。

## 默认路径：使用发布执行器

先做只读起点核对：`git status --short`、`git branch --show-current`、`git log --oneline -5`、`git remote -v`，并确认 `package.json`、`docs/releasing.md`、`.github/workflows/publish-npm.yml` 没有改变发布线。

- 如果用户通过参数给了版本，传给 `--version`；否则省略，执行器升下一个 patch（0.1.1 → 0.1.2 只是示例）。
- 在仓库根运行：

```bash
node scripts/release.mjs [--version X.Y.Z] [--title "PR 标题"]
```

执行器需要 GitHub 凭据。它优先读环境变量 `GH_TOKEN`，否则自己运行 `git credential fill`（`protocol=https`、`host=github.com`）。受限沙箱报 `sh.exe … couldn't create signal pipe` 时，只对凭据步骤提权重试，或在高权限同一进程里取得凭据并仅通过环境变量 `GH_TOKEN` 传入。**绝不回显或写入 token**。

执行器一次完成整条链路：

1. 检查工作区、无新提交、目标版本是否已上 npm，以及当前分支是否包含远端 main。
2. 创建 `release/<新版本>`，用 `npm version`（无参数时等价于 `npm version patch --no-git-tag-version`）升版本，同步当前版本文档与测试。
3. 只运行**一次** `npm run ci:parallel`：先构建一次，再并行运行技能契约、类型检查、lint 与全部测试，随后文档/打包检查。
4. 提交版本改动，用 Git Data API 回放本地提交：Git blob 上传使用有界并发，远端分支 SHA 必须等于本地 HEAD。
5. 用 API `POST /pulls` 创建 PR，等待全部 check-runs 成功，再用 `PUT /pulls/{n}/merge` 和 `merge_method: "merge"` 合并，记下 `merge_commit_sha`。
6. 在该 main SHA 上创建 tag `vX.Y.Z`；等待标签触发的 `Publish to npm` run 完成且结论 success。
7. 轮询 registry，直到 `dist-tags.latest` 为 `X.Y.Z`。若 run success 但 registry 不更新，报 Staged Publishing，提醒用户到 npmjs.com → Staged Packages 完成 2FA Approve，不把暂存当成功。

执行器成功退出后，用简短中文报告：新版本号、PR URL、main SHA、tag、Publish to npm run URL 与结论、npm latest 核对结果。

## 为什么更快

- 版本改动后只跑一次完整本地预检，不再在升版本前后各跑一次。
- `ci:parallel` 复用第一次构建的 dist，独立检查并行执行。
- CI 的 push 触发只覆盖 main；发布分支的 push 不再先跑一轮，创建 PR 后只跑一轮。标签由 Publish 工作流调用 verify，不另跑独立 CI。
- 发布分支不再通过会超时的 git push 或逐提交串行上传；Git Data API 的 blob 上传并发执行。

## 失败恢复

执行器失败时会打印失败阶段和原始错误后退出；不要 force push、不要绕过失败检查、不要覆盖 npm 已发布版本、不要泄露 token。

- 本地预检失败：修复后重新运行 `npm run ci:parallel`；工作区此时可能有待提交的版本改动，别盲目重跑整个发布。
- PR 检查失败或冲突：停下，给 PR 与失败 run 的链接，不继续 tag。
- tag 工作流失败：报告 run URL、失败 job 与原始报错；同一个版本不能重试 npm publish，修好后升新版本重新走完整流程。
- 已成功的步骤不要重复做；需要手动续跑时按下列兜底步骤从失败点继续。GitHub REST 细节见 `references/github-api.md`。

## 手动兜底（仅在执行器不可用或中断后）

1. 用 `git status` 确认起点；有改动先按内容提交。运行 `npm run ci`（或 `npm run ci:parallel`）且必须全绿；失败即停。
2. 读 registry 的 `versions` 与 `dist-tags.latest`，目标已存在就停。用 `npm version patch --no-git-tag-version` 或指定版本；用 `git grep` 找当前版本，只改当前引用，保留历史版本表述。改完再跑检查。
3. `git switch -c release/<新版本>`；只暂存发布文件并提交，提交说明如 `chore: 将版本升到 X.Y.Z 并同步文档与测试`。
4. `git push -u origin release/<新版本>`。直连超时或受限时按 `references/github-api.md` 用 Git Data API 回放提交并创建同名分支；远端 SHA 必须等于本地 HEAD。
5. API `POST /pulls` 创建 PR；正文用 `## Summary` / `## Evidence`（Before/After）/ `## Merge Danger`（Door、Blast Radius）。等全部检查通过后 `PUT /pulls/{n}/merge`，必须 merge commit、不要 squash/rebase；确认 `merged` 并记下 `merge_commit_sha`。
6. 在 main SHA 上只创建一次 tag `vX.Y.Z`。等标签触发的 `Publish to npm` run `status == completed` 且 `conclusion == success`；失败停，给 run 链接、失败 job/step 与报错原文。
7. 轮询 registry 的 `dist-tags.latest`；若工作流成功但 registry 不变，按 Staged Publishing 提示用户去 npmjs.com → Staged Packages 做 2FA Approve。
8. 结束时用简短中文摘要汇报，不追问。

任何阶段都坚持：**不要 force push**、**不要泄露 token**、不要绕过失败检查。
