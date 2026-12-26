# /acu-commit 归档与提交

> 入口技能 `acu-commit`，**仅由用户显式调用**。技能文件：`skills/acu-commit/SKILL.md`。

## 用途

审核通过后，用 `acu archive <change-id>` 把规范增量合入主规格并把整个变更目录移入归档，然后在用户明确确认提交说明与文件清单后创建**一个本地 Git 提交**。它不自动推送：不执行 `git push`，也不自动调用 `/acu-push`。归档没有独立的 `/acu-archive` 技能。

## 前置条件

- 用户显式调用 `/acu-commit`，且目标活跃变更存在；多个活跃变更时先让你选择。
- `review.md` 存在、结构有效、结论为“通过”且 `## 阻塞项` 为“无”。
- 重新调用 `acu verification --change <change-id> --json`：`currentlyVerified` 为 true 且 `verificationBlocks` 为空（没有缺失、未运行、失败、过期、外部前提缺失、待用户确认或未决检查登记）；审核报告里的验证项状态与当前证据记录编号（执行记录 `E#` 或观察记录 `O#`）必须仍与当前状态一致。
- `acu status` 消费同一份验证状态；有验证阻断时不得按它的建议运行 `/acu-commit`。没有任务清单的流程使用 `verification.md` 的变更级验证项，不要求也不得伪造 `tasks.md`；`acu validate` 拒绝“任务已勾选完成但关联验证项从未取得可接受成功证据”，但合法的完成后证据过期保留任务完成状态，重新取证即可。
- **迁移闸门**：`migration.required` 为 true、`acu validate` 报 `migration.required` 或 `acu archive` 返回 `archive.migration-required` 时，说明“需要迁移”并立即停止，不得归档、暂存或提交。按 `migration.gaps` 返回 `/acu-tasks` 补录验证项、`/acu-implement` 取得新证据或 `/acu-review` 先原样保留旧报告再写新审核；旧 `[x]`、旧文字通过、旧自动检查与旧报告不会升级为当前证据，不自动改写或把旧结论改成通过。
- 证据、配置或输入在审核后发生改变，或最新审核不是通过时停止并重新 `/acu-review`；不能手写通过、改写证据或绕过验证阻断。外部或观察验收不能用测试桩或风险接受替代，其必需义务只能通过修改已确认的规范移除。
- 适用流程包含“任务清单”时 `tasks.md` 存在；只要 `tasks.md` 存在，全部任务都是 `[x]`。
- 最终检查（`acu/config.yaml` 中已配置的命令与 `acu validate --change <change-id>`）通过。
- 当前目录是 Git 仓库；任一前置不满足就停止，不归档、不暂存、不提交。

## 典型输入

- 选定变更的 `proposal.md`、`review.md`、规范增量、`design.md`、`tasks.md` 与可选的 `prototype/NOTES.md`。
- `acu/config.yaml`、`acu/constitution.md` 的最终检查命令；相关主规格。
- Git 状态与差异：`git status --porcelain`、`git diff`、`git diff --cached`、`git log --oneline -5`。

## 典型输出

- 先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`），运行 `acu archive <change-id>`；只有本地入口不存在时才回退 `npx --yes ai-coding-universe archive <change-id>`。成功时合并规范增量、更新 `acu/specs/<capability>/spec.md`，并把 `acu/changes/<change-id>/` 移动到 `acu/archive/<change-id>/`。
- 归档前再次运行 `acu verification --change <change-id> --json` 与 `acu validate --change <change-id>`；`acu archive` 本身也会在写入前核对最新审核与当前验证状态。
- 归档失败就停止；不手工绕过，不暂存、不提交；按错误修复后重新审核/调用。
- 用户明确确认后执行 `git add -- <本次相关文件...>`（归档移动使用显式路径的 `git add -A -- acu/changes/<id> acu/archive/<id>`）与一次 `git commit -m "<中文提交说明>"`。
- 只提交本次变更相关的代码与工作流文件；无关的未提交改动不暂存、不提交、不改写、不回退。默认一次变更一个提交，只有用户明确要求时才拆分。
- 阶段摘要包含归档位置、更新的主规格、最终检查证据与本地提交 SHA；不自动调用 `/acu-push`。

## 流程要点

1. 验证全部前置闸门，包括最新审核、`currentlyVerified` 与 `verificationBlocks`；不满足时只输出诊断与建议。
2. 实际运行全部已配置的最终检查并记录命令与结果（未配置项写“未配置”）。
3. 归档前重新核对验证状态，再运行 `acu archive <change-id>`，检查退出码与归档后的目录状态。
4. 查看 Git 状态与差异，列出精确的待暂存文件清单，说明被排除的无关改动。
5. 生成全中文提交说明，展示完整文件清单、提交说明、检查结果与将执行的命令，**等待用户明确确认**。
6. 确认后才暂存并提交；提交成功后核对结果。不执行 `git push`、不使用 `--amend` / `--no-verify`、不强制推送。

## 下一步

本地提交完成后，建议由你另行显式运行 `/acu-push` 完成推送（是否推送由你决定）。若前置失败或尚未确认，按摘要回到应修复的阶段，等待你决定。
