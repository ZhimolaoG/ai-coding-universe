# 完整示例走查：按标签筛选书签

本例用一个**中等变更** `filter-bookmarks-by-tag` 走完从需求讨论到归档提交的全过程，展示 `proposal.md`、规范增量、`design.md`、`tasks.md`、`review.md` 与归档后主规格之间的对应关系，并标明每个阶段你需要确认什么。

示例项目 `bookmarks` 是一个本地书签命令行工具。示例里的 `src/`、`test/` 与 `npm test` 用来示意真实项目如何消费这些产物，不是 ACU 仓库的源码；`site/examples/filter-bookmarks-by-tag/` 保存了本页嵌入的全部示例文件。

变更目标：为 `bookmarks list` 增加可选的 `--tag <标签>` 过滤，并明确空结果与缺少标签值时的行为。

## 起点：变更前的主规格

`acu/specs/bookmarks/spec.md` 记录已有能力：保存书签（`REQ-BOOK-001`）与列出书签（`REQ-BOOK-002`）。它们是主规格的一部分，本次变更不能直接改写它们。

<<< @/examples/filter-bookmarks-by-tag/before/acu/specs/bookmarks/spec.md

## 1. 需求讨论：/acu-discuss

你在 Agent 中显式输入 `/acu-discuss`，描述“想按标签筛选书签”。技能按设计树逐轮提问，例如：

- Q1：这个问题属于小改动、中等变更还是大功能？推荐：中等变更，因为要改列表命令的对外行为、增加参数并补充规范；需要你确认。
- Q2：标签值是否区分大小写？推荐：按保存的标签原值精确匹配；需要你确认。
- Q3：不存在的标签应报错还是返回空结果？推荐：输出空结果提示并以成功状态结束；缺少标签值才是用法错误；需要你确认。

你回答后，技能会请你确认变更 ID、规模、流程与跳过阶段。这里你确认：ID 为 `filter-bookmarks-by-tag`，规模为 `中`，适用流程为需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交，不跳过任何阶段；示例项目已经初始化 Git 并有一次基线提交，基线提交记为 `c62fe5d`（实际使用时由 `git rev-parse HEAD` 取得完整 SHA）。

**你的确认点**：逐轮问题的答案；规模与适用流程；是否需要跳过阶段及原因；变更 ID；背景、目标、预期结果、范围与约束。

确认后写入 `acu/changes/filter-bookmarks-by-tag/proposal.md`：

<<< @/examples/filter-bookmarks-by-tag/change/proposal.md

## 2. 规范设计：/acu-spec

你显式调用 `/acu-spec`。它读取提案、术语表与现有主规格，把可观察行为写进按能力的规范增量：**修改** `REQ-BOOK-002`（按标签筛选），**新增** `REQ-BOOK-003`（空结果与缺少标签值）。实现方式不进入规范，而是写进独立的 `design.md`。

**你的确认点**：未决需求问题的答案；需求编号、规范用语与验收场景；修改需求提供的是完整替换全文；能力划分；`design.md` 中的方案、接口、测试接缝与取舍。

`acu/changes/filter-bookmarks-by-tag/specs/bookmarks/spec.md`：

<<< @/examples/filter-bookmarks-by-tag/change/specs/bookmarks/spec.md

`acu/changes/filter-bookmarks-by-tag/design.md`：

<<< @/examples/filter-bookmarks-by-tag/change/design.md

## 3. 任务清单：/acu-tasks

`/acu-tasks` 把规范增量与设计拆成带稳定编号的垂直切片。每个任务写明对应需求、依赖与可核对的验证标准；两条需求都被覆盖，依赖只指向编号更小的任务。

**你的确认点**：任务切分是否足够小且可独立验证；`T1 → T2 → T3` 的依赖顺序；每项任务的验证标准。

<<< @/examples/filter-bookmarks-by-tag/change/tasks.md

你可以在项目里运行：

```bash
acu validate --change filter-bookmarks-by-tag
```

此时校验通过，因为提案、规范增量与已存在的任务清单都合法。

## 4. 实现：/acu-implement

你显式调用 `/acu-implement`。实现按 `T1 → T2 → T3` 进行；行为变更先写会失败的测试再写最小实现，每完成并通过验证一项才把对应复选框改成 `[x]`。实现阶段不创建 Git 提交，也不自动开始审核。

**你的确认点**：完成的任务与检查命令结果；测试先行的红-绿证据；任何豁免及其理由；是否还有冲突或未完成项。全部完成并校验通过后，由你确认并显式调用下一步。

## 5. 审核：/acu-review

`/acu-review` 围绕本次变更差异，分别给出规范轴与质量轴结论，调用 `acu verification --change filter-bookmarks-by-tag --json` 逐项读取验证项当前状态与当前执行记录编号，并实际运行 `acu/config.yaml` 中配置的检查命令。本示例只配置了 `npm test`，已配置检查只记录它的实际结果；真实运行且有执行记录的补充验证写在「补充验证」并引用记录编号，不因未配置而被判成编造。`## 验证证据` 逐项记录验证项的状态与实际记录，`## 验证证据` 中任何未运行、失败、过期或未决登记都会阻止通过。本示例 V1 当前通过并引用 E1，结论为“通过”，阻塞项为“无”。

**你的确认点**：审核范围与比较基线；两轴发现的问题；已配置检查与补充验证；验证项当前状态与真实证据；阻塞项的修复与复审；是否接受建议项。只有通过且没有验证阻断后，下一步才是 `/acu-commit`。

<<< @/examples/filter-bookmarks-by-tag/change/review.md

此时 `acu status` 显示该变更处于“提交”阶段、下一步为 `/acu-commit`，任务进度为 `3/3`。

## 6. 归档与提交：/acu-commit

示例项目已初始化 Git 并有基线提交 `c62fe5d`，因此满足 `/acu-commit` 的 Git 前置条件。若你的项目还不是 Git 仓库，请先在项目根目录运行 `git init` 并创建一次基线提交；`/acu-commit` 不会替你初始化仓库，非 Git 目录会被拒绝。

你显式调用 `/acu-commit`。它先重新调用 `acu verification` 确认最新审核通过、`currentlyVerified` 为 true 且 `verificationBlocks` 为空，任务全部完成、最终检查通过且当前是 Git 仓库，然后调用：

```bash
acu archive filter-bookmarks-by-tag
```

归档输出：

```text
归档成功：filter-bookmarks-by-tag
已合并 1 个能力的规范增量到主规格：bookmarks。
更新的主规格：acu/specs/bookmarks/spec.md。
变更目录已移动到：acu/archive/filter-bookmarks-by-tag
```

归档只做规范合并与目录移动：

- `REQ-BOOK-001` 未在增量中涉及，原样保留；
- `REQ-BOOK-002` 被“修改需求”的完整全文**原位替换**；
- `REQ-BOOK-003` 被“新增需求”按增量顺序**追加**；
- `acu/changes/filter-bookmarks-by-tag/` 整个移动到 `acu/archive/filter-bookmarks-by-tag/`，原始规范增量保留在归档目录中。

归档后的主规格 `acu/specs/bookmarks/spec.md`：

<<< @/examples/filter-bookmarks-by-tag/after/acu/specs/bookmarks/spec.md

随后 `/acu-commit` 展示本次将暂存的完整文件清单与中文提交说明（例如“docs: 归档 filter-bookmarks-by-tag 并更新书签规范”），并等待你明确确认。**你的确认点**：待暂存文件清单（无关改动必须排除）、中文提交说明、最终检查证据；未确认前不会 `git add` 或 `git commit`。确认后只创建一个本地提交，**不自动推送**。

## 7. 可选推送：/acu-push

推送不是提交的一部分。需要推送时，由你另行显式运行 `/acu-push`：它会先展示当前分支、远程、目标分支与待推送提交，等待你确认；已有 upstream 时运行普通 `git push`，首次推送运行 `git push -u origin <branch>` 设置 upstream。它不创建 PR/MR、不自动合并、不删除分支，也绝不 force push。

**你的确认点**：分支与远程、待推送提交、是否首次设置 upstream。推送失败时如实报告原因并停止。

## 各阶段对应关系速览

| 阶段 | 入口技能 | 产物 | 用户确认什么 | 归档后的落点 |
|---|---|---|---|---|
| 需求讨论 | `/acu-discuss` | `proposal.md` | 答案、规模、流程、跳过原因、变更 ID、基线 | 随变更目录移动到 `acu/archive/` |
| 规范设计 | `/acu-spec` | `specs/bookmarks/spec.md`、`design.md` | 需求与验收场景、设计取舍 | 增量参与合并后原样归档；主规格被更新 |
| 任务清单 | `/acu-tasks` | `tasks.md` | 任务切分、依赖、验证标准 | 随变更目录归档 |
| 实现 | `/acu-implement` | 源码、测试、`tasks.md` 复选框 | 已完成项与检查结果 | 源码进入提交；任务状态随变更归档 |
| 审核 | `/acu-review` | `review.md` | 两轴结论、已配置检查、补充验证、验证证据、外部与观察验收、阻塞项 | 随变更目录归档 |
| 提交 | `/acu-commit` | 主规格、归档目录、本地提交 | 文件清单与提交说明 | `acu/specs/` + `acu/archive/<id>/` |
| 推送（可选） | `/acu-push` | 远程分支更新 | 分支、远程与待推送提交 | 不产生工作流文件 |

归档完成后，`acu status` 不再列出这个活跃变更；历史需求以 `acu/specs/bookmarks/spec.md` 为准，原始提案、增量、设计与审核记录在 `acu/archive/filter-bookmarks-by-tag/` 中可追溯。
