# 完整示例走查：按标签筛选书签

本例用一个**中等变更** `filter-bookmarks-by-tag` 走完一次独立变更的全过程，展示 `proposal.md`、`spec.md`、可选 `design.md`、`tasks.md`、`review.md` 与归档目录的对应关系，并标明每个阶段你需要确认什么。每个变更都新建自己的 Spec 与任务；**不维护主规格，不合并 Spec，代码与测试是最终事实源**。

示例项目 `bookmarks` 是一个本地书签命令行工具。示例里的 `src/`、`test/` 与 `npm test` 用来示意真实项目如何消费这些产物，不是 ACU 仓库的源码；`site/examples/filter-bookmarks-by-tag/` 保存了本页嵌入的示例文件。

变更目标：为 `bookmarks list` 增加可选的 `--tag <标签>` 过滤，并明确空结果与缺少标签值时的行为。

## 1. 需求讨论：/acu-discuss

你显式输入 `/acu-discuss`，描述“想按标签筛选书签”。技能结合当前代码与测试逐轮提问：

- Q1：这次变更的影响面与规模建议？推荐：中等变更，用于说明设计深度；**仍必须有自己的 Spec 与任务**。
- Q2：标签值是否区分大小写？推荐：按保存的标签原值精确匹配。
- Q3：不存在的标签应报错还是返回空结果？推荐：输出空结果提示并以成功状态结束；缺少标签值才是用法错误。

你回答后，技能请你确认变更 ID、规模、范围与需求共识。这里确认 ID 为 `filter-bookmarks-by-tag`、规模为 `中`，不跳过独立 Spec 或任务；示例项目已有一次基线提交 `c62fe5d`（实际使用时由 `git rev-parse HEAD` 取得完整 SHA）。

**你的确认点**：逐轮问题的答案；规模；变更 ID；背景、目标、预期结果、范围与约束。

确认后写入 `acu/changes/filter-bookmarks-by-tag/proposal.md`：

<<< @/examples/filter-bookmarks-by-tag/change/proposal.md

## 2. 行为契约：/acu-spec

你显式调用 `/acu-spec`。它读取提案、当前代码、术语表与 ADR，把本次要观察到的行为写成一份独立的 `spec.md`：本次需求 `REQ-BOOK-002`（列出并按标签筛选）与 `REQ-BOOK-003`（空结果与缺少标签值）直接写在文件里，**没有“新增/修改/删除”操作小节，也没有按能力拆分的目录或主规格**。

**你的确认点**：未决需求问题的答案；需求编号、规范用语与验收场景；是否依赖当前代码的既有行为；可选的 `design.md` 中的方案、接口、测试接缝与取舍。

`acu/changes/filter-bookmarks-by-tag/spec.md`：

<<< @/examples/filter-bookmarks-by-tag/change/spec.md

`acu/changes/filter-bookmarks-by-tag/design.md`（可选）：

<<< @/examples/filter-bookmarks-by-tag/change/design.md

## 3. 任务清单：/acu-tasks

`/acu-tasks` 把本次 Spec 与可选设计拆成带稳定编号的垂直切片。每个任务写清对应需求、依赖与验证标准，并在 `验证：` 中写明**覆盖率门槛（未指定默认 100%）与变异测试要求**；两条需求都被覆盖，依赖只指向编号更小的任务。

**你的确认点**：任务切分是否足够小且可独立验证；`T1 → T2 → T3` 的依赖顺序；每项任务的验证标准、覆盖率门槛与变异测试要求。

<<< @/examples/filter-bookmarks-by-tag/change/tasks.md

你可以在项目里运行：

```bash
acu validate --change filter-bookmarks-by-tag
```

此时校验通过，因为提案、本次 Spec 与任务清单都合法。

## 4. 实现：/acu-implement

你显式调用 `/acu-implement`。实现按 `T1 → T2 → T3` 进行；行为变更先写会失败的测试再写最小实现，实际运行测试、覆盖率与变异测试，并取得当前验证证据；每完成一项并把证据落实后才将复选框改为 `[x]`。实现阶段不创建 Git 提交，也不自动开始审核。

**你的确认点**：完成的任务与检查命令结果；测试先行的红-绿证据；覆盖率门槛（默认 100%）是否达到；变异测试得分与存活变异体的处理结论；任何豁免及理由；是否还有冲突或未完成项。

## 5. 审核：/acu-review

`/acu-review` 围绕本次变更差异，分别给出规范轴与质量轴结论，调用 `acu verification --change filter-bookmarks-by-tag --json` 逐项读取验证项当前状态与当前执行记录编号，并实际运行 `acu/config.yaml` 中配置的检查命令。本示例只配置了 `npm test`；测试质量审查还必须核对本次生产代码的覆盖率是否达到约定门槛、变异测试是否实际运行并达到标准。`## 验证证据` 中任何未运行、失败、过期或未决登记都会阻止通过。本示例 V1 当前通过并引用 E1，结论为「通过」，阻塞项为「无」。

**你的确认点**：审核范围与比较基线；两轴发现的问题；已配置检查与补充验证；测试质量与覆盖率/变异测试证据；阻塞项修复与复审。只有通过且没有验证阻断后，下一步才是 `/acu-commit`。

<<< @/examples/filter-bookmarks-by-tag/change/review.md

此时 `acu status` 显示该变更处于「提交」阶段、下一步为 `/acu-commit`，任务进度为 `3/3`。

## 6. 原样归档与提交：/acu-commit

示例项目已初始化 Git 并有基线提交 `c62fe5d`；若你的项目还不是 Git 仓库，请先运行 `git init` 并创建基线提交。

你显式调用 `/acu-commit`。它先重新调用 `acu verification` 确认最新审核通过、`currentlyVerified` 为 true 且 `verificationBlocks` 为空，任务全部完成、独立 Spec 与任务合法、最终检查通过且当前是 Git 仓库，然后调用：

```bash
acu archive filter-bookmarks-by-tag
```

归档输出：

```text
归档成功：filter-bookmarks-by-tag
已保留独立行为契约：acu/changes/filter-bookmarks-by-tag/spec.md（未合并、未改写）。
变更目录已移动到：acu/archive/filter-bookmarks-by-tag
```

归档只移动整个变更目录：

- `acu/changes/filter-bookmarks-by-tag/` 改名为 `acu/archive/filter-bookmarks-by-tag/`；
- `spec.md`、`proposal.md`、`tasks.md`、`design.md`、`review.md` 与证据逐字节保留；
- 不创建、不读取、不修改 `acu/specs/`；不把本次 Spec 合并进任何旧 Spec；其它活跃变更不受影响。

随后 `/acu-commit` 展示本次将暂存的完整文件清单与中文提交说明（例如“feat: 归档 filter-bookmarks-by-tag 并保留本次契约”），并等待你明确确认。**你的确认点**：待暂存文件清单（无关改动必须排除）、中文提交说明、最终检查证据。未确认前不会 `git add` 或 `git commit`；确认后只创建一个本地提交，**不自动推送**。

## 7. 可选推送：/acu-push

推送不是提交的一部分。需要时由你另行显式运行 `/acu-push`：它展示当前分支、远程、目标分支与待推送提交，等待你确认；已有 upstream 时运行普通 `git push`，首次推送运行 `git push -u origin <branch>`。它不创建 PR/MR、不自动合并、不删除分支，也绝不 force push。

## 各阶段对应关系速览

| 阶段 | 入口技能 | 产物 | 用户确认什么 | 归档后的落点 |
|---|---|---|---|---|
| 需求讨论 | `/acu-discuss` | `proposal.md` | 答案、规模、变更 ID、基线、范围 | 随变更目录移动 |
| 规范设计 | `/acu-spec` | `spec.md`、可选 `design.md` | 本次需求与验收场景、设计取舍 | Spec 原样归档，不合并 |
| 任务清单 | `/acu-tasks` | `tasks.md` | 任务切分、依赖、验证标准、测试要求 | 随变更目录归档 |
| 实现 | `/acu-implement` | 源码、测试、证据、`tasks.md` | 已完成项、覆盖率与变异测试结果、检查结果 | 源码进入提交；任务状态归档 |
| 审核 | `/acu-review` | `review.md` | 两轴结论、检查、证据、阻塞项 | 随变更目录归档 |
| 提交 | `/acu-commit` | 归档目录、本地提交 | 文件清单与提交说明 | `acu/archive/<id>/`，无主规格 |
| 推送（可选） | `/acu-push` | 远程分支更新 | 分支、远程与待推送提交 | 不产生工作流文件 |

归档完成后，`acu status` 不再列出这个活跃变更；本次独立 Spec、任务、证据与审核记录都在 `acu/archive/filter-bookmarks-by-tag/` 中可追溯。代码与测试是已实现行为的唯一事实源，未来任何变化必须新开变更。
