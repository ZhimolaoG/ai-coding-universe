# /acu-help 路由参考（只读）

本文件是 `/acu-help` 的只读参考：状态从哪里来、阶段如何对应下一步入口技能，以及命令速查。使用本文件时不要修改任何仓库文件，也不要代替用户执行 `/acu-*` 技能。

## 状态从哪里来

先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口，ai-coding-universe 自身是 `node ./dist/cli.js`；或 `node_modules/.bin/acu`），优先运行只读的 `acu status`；只有本地入口不存在时才回退到 `npx --yes ai-coding-universe status`。不要只检查 `acu` 是否在 PATH 中。可加 `--json` 读取结构化字段，或用 `--change <change-id>` 只看一个变更。CLI 不可用时说明“未运行 acu status”，改为读取：

- `acu/config.yaml`（是否存在且可读）与 `acu/constitution.md`；
- `acu/changes/<change-id>/proposal.md`（标题、规模、适用流程、跳过阶段）；
- `acu/changes/<change-id>/spec.md`（是否有行为契约）；
- `acu/changes/<change-id>/tasks.md`（任务未完成与已完成数）；
- `acu/changes/<change-id>/diagnosis.md`（缺陷修复流程的状态：进行中、已定位、已修复或受阻）；
- `acu/changes/<change-id>/review.md`（审核结论：通过、阻塞或缺失）。

`acu status --json` 的稳定字段：顶层 `version`、`configured`、`changes`；每个变更含 `id`、`title`、`size`、`stage`、`tasks`（`{ done, total }` 或 `null`）、`next`、`reason`、`migration`（旧活跃变更需要补录时为带 `required` 与 `gaps` 的对象，否则为 `null`）。`acu verification --change <change-id> --json` 也输出同一 `migration`；`acu validate` 的 `migration.required` 表示需要迁移，应先按缺口补录而不是继续。

## 阶段 → 下一步入口技能

| 当前最可能的阶段 | 判断依据（只读） | 建议下一步 | 理由 |
| --- | --- | --- | --- |
| 未初始化 | 没有可读取的 `acu/config.yaml` | 先 `npx ai-coding-universe init`，再 `/acu-init` | 先安装 ACU 技能，再生成项目配置与原则 |
| 已初始化、待讨论 | 有配置，但没有活跃变更，或变更缺少 `proposal.md` | `/acu-discuss`（新需求）；`/acu-bugfix`（异常日志或现象） | 讨论需求并创建提案；有缺陷症状时可直接走缺陷修复路径 |
| 缺陷修复 | 适用流程含 `缺陷修复`，`diagnosis.md` 缺失、无效或状态为进行中 / 已定位 / 受阻 | `/acu-bugfix` | 建立并收紧反馈回路、证实根因、完成最小修复与回归保护；同时产出本次独立 Spec 与任务 |
| 规范设计 | 尚未有本次独立 `spec.md` | `/acu-spec` | 写出本次需求编号、外部可观察行为与验收场景 |
| 任务清单 | 已有 `spec.md`，但没有 `tasks.md`（或还没有任务） | `/acu-tasks` | 把本次行为契约与可选设计拆成带覆盖率门槛、变异测试要求与验证标准的任务 |
| 需要迁移 | 旧活跃变更没有新格式 `## 验证项` 或仍在使用旧格式 `review.md`；`migration.required` 为 true | 缺验证项 → `/acu-tasks`；缺当前证据 → `/acu-implement`；仅缺新审核 → `/acu-review` | 按 `migration.gaps` 补录验证项、用 `acu verify`/`acu observe`/真实外部验收取得新证据、先原样保留旧报告再写新审核；旧勾选、旧文字通过、旧自动检查与旧报告不会升级为当前证据 |
| 实现 | `tasks.md` 中还有未完成任务 | `/acu-implement`；需要逐任务测试-修复闭环或轮次上限时可用 `/acu-implement-with-test` | 按任务清单实现并取得覆盖率、变异测试与验证证据，再勾选完成项；后者一次只做一个任务，测试通过才推进，失败就修复重测，`--max-rounds <N>` 按任务独立限制测试轮次 |
| 审核 | 任务全部完成但没有 `review.md`，或结论为阻塞 | `/acu-review` | 尚未审核或需要复审并更新审核报告；阻塞时先修复阻塞项 |
| 提交 | `review.md` 的结论为通过且当前验证无阻断 | `/acu-commit` | 原样归档整个独立变更目录，不合并 Spec，并在用户确认后创建本地提交 |
| 推送（可选） | 已有本地提交，用户另行提出推送 | `/acu-push` | 由用户显式发起的独立推送阶段；不创建 PR/MR、不自动合并、不删除分支 |
| 可选验证原型 | 提案适用流程含原型，且存在需要实际验证的界面或状态问题 | `/acu-prototype` | 先以最便宜的原型验证问题，再回到规范或实现 |

- 每次变更都独立立项，必须有自己的 `spec.md` 与 `tasks.md`；规模只用于说明范围，不构成跳过阶段或省略产物的依据。
- `/acu-implement-with-test` 是用户可显式选择的实现入口，不改变 `acu status` 的阶段推断；`--max-rounds` 省略时没有固定上限，轮次耗尽时当前任务保持未完成，不得开始后续任务。

### 缺陷修复流程

- 适用流程含 `缺陷修复`（通常为 `缺陷修复 → 审核 → 提交`）时，以 `acu status` 与 `diagnosis.md` 的状态为准。
- `diagnosis.md` 缺失、无效、状态为 `进行中`、`已定位` 或 `受阻` 时，建议 `/acu-bugfix`；`已修复` 后仍须核对本次独立 `spec.md` 与 `tasks.md` 是否齐全，再按审核状态走 `/acu-review` 与 `/acu-commit`。
- 缺陷修复也必须有本次 Spec 与任务；如果发现其实是新功能、需要新行为或大型重构，建议 `/acu-discuss` 并新建相应变更。

### 多个活跃变更

存在多个活跃变更时，逐个列出 `<change-id>`、标题、规模、任务进度、阶段与下一步建议；提醒用户先选定一个 `<change-id>` 再显式调用入口技能。不要替用户选择，也不要修改任何变更的产物。

## 命令速查（全部只读）

下表与上文中的 `acu` 命令都先按上面的本地 CLI 规则解析入口。

| 用途 | 命令 |
| --- | --- |
| 查看状态 | `acu status` |
| 按变更查看状态 | `acu status --change <change-id>` |
| 机器可读状态 | `acu status --json` |
| 本地入口不存在时回退查看状态 | `npx --yes ai-coding-universe status` |
| 校验 ACU 产物 | 按本地 CLI 优先规则运行 `acu validate`；本地入口不存在时才回退 `npx --yes ai-coding-universe validate` |
| 安装技能（首次） | `npx ai-coding-universe init --agent <平台>` |
| 初始化项目配置 | 在 Agent 中显式运行 `/acu-init` |

`/acu-help` 只读取状态并给出建议，不运行上述安装、初始化或任何写入命令，也不自动调用任何 `/acu-*` 技能；需要执行时由用户自己显式调用。
