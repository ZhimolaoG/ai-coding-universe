# `acu/agents/work-items.md` 模板

`acu/agents/work-items.md` 是写给后续 Agent 的**工作项约定**：这个仓库把什么当作工作项、存在哪里、状态怎么读、怎么推进。ACU 里的工作项就是**变更**。它不是 issue tracker，也不依赖外部追踪器。

将下面代码块的内容写入 `acu/agents/work-items.md`（目录不存在时先创建）。它是写给后续 Agent 的仓库约定，不参与 `acu validate`。

```markdown
# 工作项约定

本仓库用 ACU 工作流管理变更。工作项就是一次变更；不使用 GitHub / GitLab Issues，也不使用 `.scratch/`。

## 工作项在哪里

- 一个工作项对应一个变更：`acu/changes/<change-id>/`。`<change-id>` 使用小写 kebab-case，在活跃与归档变更中唯一。
- 变更的入口是 `proposal.md`：记录背景与问题、目标、预期结果、范围、约束、规模、适用流程、跳过阶段与原因、基线提交。
- 每次变更新建自己的需求（`proposal.md`）、独立行为契约（`acu/changes/<change-id>/spec.md`）与任务（`tasks.md`）；归档时由 `acu archive` 原样移动整个变更目录，不合并、不改写任何 Spec。代码与测试是最终事实源。
- 任务位于 `acu/changes/<change-id>/tasks.md`：编号 `T1`、`T2`……，用 `- [ ]` / `- [x]` 记录完成状态。
- 设计是 `design.md`，审核报告是 `review.md`，可选原型在 `prototype/`。
- 已归档的变更在 `acu/archive/<change-id>/`，内容不再修改。

## 状态怎么读

状态不是贴上去的标签，而是 `acu status` 从 `acu/` 的产物推断：

- 变更的阶段：从提案、行为契约、任务、审核报告推断；`acu status` 给出当前阶段与下一步建议。
- 任务的完成状态：`tasks.md` 中的 `- [ ]` 与 `- [x]`。
- 审核结论：`review.md` 开头的 `结论：通过` 或 `结论：阻塞`。
- 活跃还是归档：看它在 `acu/changes/` 还是 `acu/archive/`。

## 查看与推进

- `acu status`：列出活跃变更、阶段与下一步建议；`acu status --json` 输出机器可读结果。
- `acu validate`：校验配置、提案、行为契约、任务与审核报告；`acu validate --change <change-id>` 只校验一个变更。
- 运行上述命令时先按 `AGENTS.md` 中 ACU 受管区块的“先解析本地 CLI”规则：检查根 `package.json` 的 `bin` 字段中名为 `acu` 的入口，以及 `node_modules/.bin/acu`。只有本地入口不存在时，才使用 `npx --yes ai-coding-universe <子命令>`；不要把 `acu` 不在 PATH 中当成没有本地 CLI。
- 新建或推进工作项走 ACU 入口技能：`/acu-discuss` → `/acu-spec` → `/acu-tasks` → `/acu-implement` → `/acu-review` → `/acu-commit`。`/acu-prototype` 可选；每次变更都必须有自己的 Spec 与任务，不能按小改动跳过。
- 每个阶段结束都要展示摘要、等待用户确认，不要自动推进。

## 边界

- ACU 0.1 不对接外部 issue tracker：不要把工作项写到 GitHub / GitLab Issues，也不要为此创建 `.scratch/`。
- 本文件只回答工作项在哪里、状态怎么读；产物的格式、校验规则与阶段闸门以 ACU 技能与 `acu validate` 的结果为准。
```

## 可替换的部分

- 用户提出改用外部 issue tracker 或 `.scratch/` 等工作项来源时，说明 ACU 0.1 的边界：工作项仍是 `acu/changes/<change-id>/` 下的变更，不对接外部 issue tracker，也不使用 `.scratch/`；“工作项在哪里”与“边界”两节保持不变。
- 不要写入具体变更的 ID、标题或进度。
- 更新模式下先展示现有全文与建议差异，只改用户确认的内容。
