# /acu-help 帮助

> 入口技能 `acu-help`，**仅由用户显式调用**。技能文件：`skills/acu-help/SKILL.md`。

## 用途

只读当前仓库状态，回答三个问题：有哪些活跃变更、最可能处于哪个阶段、下一步应显式调用哪个 `/acu-*` 入口技能以及为什么。它只给建议：不改任何文件，不写代码、规范、任务、审核或提交，不代替用户执行下一个技能，也不自动调用任何 `/acu-*`。

## 前置条件

- 用户显式调用 `/acu-help`，想了解当前进展或不知道该用哪个入口技能。
- 适用于任何仓库状态：未初始化、已初始化但还没有活跃变更、一个或多个活跃变更。
- 存在多个活跃变更时逐个说明，不替用户选择要操作哪一个。

## 典型输入

- 仓库状态：先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`），优先运行只读的 `acu status`（可加 `--json`），或 `acu status --change <change-id>`；只有本地入口不存在时才回退 `npx --yes ai-coding-universe status`。
- 当 CLI 也不可用时，直接只读检查 `acu/config.yaml`、`acu/constitution.md`、`acu/changes/<change-id>/proposal.md`、`spec.md`、`diagnosis.md`、`tasks.md` 与 `review.md`，并如实告诉用户“未运行 acu status”。
- `acu/GLOSSARY.md`、`acu/adr/`、`acu/archive/` 可作只读背景；遗留 `acu/specs/` 不是当前需求来源。

## 典型输出

- 不产生任何文件或提交。输出中文状态说明：每个活跃变更的 `<change-id>`、标题、规模、任务进度（例如 `2/5`；没有任务清单时写“无任务清单”）、最可能所处的阶段、下一步建议的入口技能与理由。
- 存在多个活跃变更时逐个说明每个变更的下一步，提醒用户先选定 `<change-id>` 再显式调用入口技能。
- 已初始化但没有活跃变更时，说明当前没有活跃变更；新需求建议 `/acu-discuss`，异常日志或现象描述的缺陷建议 `/acu-bugfix`。

## 流程要点

按同一规则（`acu status` 或手工读取文件）给出路由建议：

- 没有可读取的 `acu/config.yaml`：先运行 `npx ai-coding-universe init` 安装技能，再在 Agent 中运行 `/acu-init`。
- 还没有本次独立的 `spec.md`：建议 `/acu-spec`。
- 已有本次 `spec.md` 但还没有 `tasks.md` 或任务为空：建议 `/acu-tasks`。
- `acu status --json` 的 `stage` 为 `需要迁移` 或 `migration.required` 为 true：说明缺失的验证项、当前证据或新审核，按 `migration.gaps` 建议 `/acu-tasks` 补录验证项、`/acu-implement` 补录重验，或 `/acu-review` 先原样保留旧报告再写新审核；不自动改写旧产物，不建议直接提交。
- 有任务未完成：建议 `/acu-implement`；用户需要逐任务的测试-修复闭环或 `--max-rounds <N>` 轮次上限时，也可由用户显式选择 `/acu-implement-with-test`。
- 任务全部完成但无审核报告或结论为阻塞：建议 `/acu-review`；阻塞时先修复阻塞项，再重新运行 `/acu-review` 复审。
- 审核结论为通过：建议 `/acu-commit`。
- 每次变更都必须有独立 Spec 与任务，没有“小改动”跳过路径。
- 缺陷修复流程：`diagnosis.md` 缺失、无效、状态为 `进行中` / `已定位` / `受阻` 时建议 `/acu-bugfix`；`已修复` 后仍须补齐本次 `spec.md` 与 `tasks.md`，再按审核结论走 `/acu-review` 与 `/acu-commit`。
- 提交之后：`/acu-push` 是用户可选的独立下一步，只有用户显式调用时才会推送；本技能不执行推送。
- 需要先验证方案时，可按提案的适用流程建议可选的 `/acu-prototype`。
- 未初始化时：先 `npx ai-coding-universe init` 安装，再 `/acu-init` 初始化。

## 下一步

无固定下一步：本技能只读且只给路由建议，是否调用、调用哪个 `/acu-*` 由你决定。它不会自动调用下一个技能，也不会修改任何文件。
