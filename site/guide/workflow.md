# 工作流总览

ACU 把一次变更组织成一条可暂停、可恢复、由用户掌控节奏的链路。所有状态都在仓库文件中：新会话只要读取磁盘就能继续。

## 核心模型

- **主规格**：`acu/specs/<capability>/spec.md`，按能力长期记录系统应当做什么，只反映已归档变更的最终需求。
- **变更**：`acu/changes/<change-id>/`，一次有明确边界的需求或修改，拥有提案、规范增量、设计、任务清单、审核报告与可选的原型。
- **规范增量**：`acu/changes/<change-id>/specs/<capability>/spec.md`，用“新增需求 / 修改需求 / 删除需求”描述对主规格的要求变化。
- **归档**：`acu/archive/<change-id>/`，审核通过后由 `acu archive` 把增量并入主规格，并保留原始增量作为历史。

主规格只由归档合并更新；进行中的变更不会直接改主规格。每个阶段只读写当前变更自己的目录，多个活跃变更互不覆盖。

## 三档流程

| 规模 | 适用流程 | 适用情况（示例） |
|---|---|---|
| 小改动 | 需求讨论 → 实现 → 审核 → 提交 | 修改文案、调整一个已有行为的小改动 |
| 中等变更 | 需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交 | 增加一个新能力或跨多个文件的行为变化 |
| 大功能 | 需求讨论 → 原型（可选）→ 规范设计 → 任务清单 → 实现 → 审核 → 提交 | 需求仍有不确定点、影响面较大的功能 |

- 规模由 `/acu-discuss` 根据影响面建议并由用户确认；“小改动”并不意味着少问问题。
- `/acu-prototype` 是可选的验证阶段，永远不强制。
- 除本来就是可选的阶段外，跳过任何阶段都必须得到用户**明确同意**，并在提案的“跳过阶段”“跳过原因”中写明。
- `需求讨论` 是必经阶段，不能跳过；`/acu-push` 在提交后另行决定，不属于裁剪路径。

## 阶段与闸门

每个技能结束前都展示四部分摘要：完成了什么、关键决定、待确认事项、下一阶段建议，然后**停下等待用户确认**。Agent 不得自动调用下一个技能。`disable-model-invocation: true` 在支持它的平台生效；不支持该字段的平台只能依靠技能正文的最佳努力约束。

| 阶段 / 入口 | 主要输入 | 产物 / 动作 | 用户确认什么 | 确认后的建议下一步 |
|---|---|---|---|---|
| `/acu-init` 初始化 | 仓库事实、用户回答 | `acu/config.yaml`、`acu/constitution.md`、`acu/agents/` 约定层、`acu/` 目录骨架、ACU 受管区块 | 项目名称、技术栈、检查命令、项目约定、约定层内容与候选写入内容 | `/acu-discuss` |
| `/acu-discuss` 需求讨论 | 用户想法、已有规格与文档、Git 事实 | `proposal.md`（含规模、流程、跳过原因与基线） | 逐轮问题答案、规模与流程、跳过阶段与原因、变更 ID、需求共识 | `/acu-spec`（中等/大功能）；`/acu-implement`（小改动）；可选 `/acu-prototype` |
| `/acu-spec` 规范设计 | 提案、术语表、ADR、现有主规格 | 按能力的规范增量、`design.md` | 未决需求问题的答案、需求编号与验收场景、能力划分、设计取舍 | `/acu-tasks`（或跳过任务清单时 `/acu-implement`） |
| `/acu-prototype` 验证原型 | 待验证的问题、已有规范/设计 | `prototype/` 与 `prototype/NOTES.md`，结论回写规范或设计 | 要验证的问题与判断标准、原型的操作观察、结论与回写内容 | `/acu-spec`、`/acu-tasks` 或 `/acu-discuss` |
| `/acu-tasks` 任务清单 | 规范增量、`design.md` | `tasks.md` | 垂直切片、任务编号、依赖、验证标准与需求覆盖 | `/acu-implement` |
| `/acu-implement` 实现 | 任务清单（小改动为提案的预期结果） | 代码与测试、更新 `tasks.md` 复选框 | 已完成任务与检查结果、豁免理由、未决冲突 | `/acu-review` |
| `/acu-review` 审核 | 规范、设计、任务、改动差异、配置的检查命令 | `review.md`（规范轴、质量轴、自动检查、阻塞项、建议项） | 审核范围与基线、阻塞项修复、复审结果 | 结论“通过”才建议 `/acu-commit`；阻塞则回到实现或更早阶段 |
| `/acu-commit` 归档与提交 | 通过的审核、任务完成状态、最终检查 | 合并主规格、移动变更到 `acu/archive/`、一个本地 Git 提交 | 归档后的结果、待暂存文件清单、中文提交说明、最终检查证据 | `/acu-push`（可选，由用户另行显式调用） |
| `/acu-push` 推送 | 已提交的分支与远程 | 普通推送（必要时设置 upstream） | 分支、远程与待推送提交、是否首次设置 upstream | 无（不创建 PR/MR） |
| `/acu-help` 帮助 | 仓库状态（只读） | 无文件产物；阶段判断与下一步建议 | 不适用（只读建议） | 由用户决定是否按建议调用入口技能 |

## 阶段闸门的含义

- **不自动推进**：技能结束前必须等待用户确认，不能自动调用下一个 `/acu-*`。
- **有阻塞项就不能通过**：`/acu-review` 只有在阻塞项为零时才能写“通过”；有阻塞项必须修复并复审、更新 `review.md`。
- **跳过要留痕**：提案记录跳过阶段与原因；需求讨论不可跳过。
- **多个活跃变更**：若存在多个活跃变更且用户未指明，技能会先列出全部 `<change-id>` 与标题让用户选择，得到回答前只读。
- **不伪造证据**：未配置的检查写“未配置”，未能运行的校验要写明“未运行 acu validate”，不能声称通过。

## 目录结构

```text
your-project/
├─ acu/
│  ├─ config.yaml                 # 项目配置与检查命令
│  ├─ constitution.md             # 项目原则
│  ├─ GLOSSARY.md                 # 领域术语（按需产生）
│  ├─ adr/                        # 架构决定（按需产生）
│  ├─ agents/
│  │  ├─ work-items.md            # 工作项约定（/acu-init 写入）
│  │  └─ domain.md                # 领域文档读取规则（/acu-init 写入）
│  ├─ specs/<capability>/spec.md  # 长期主规格（归档时更新）
│  ├─ changes/<change-id>/        # 活跃变更
│  │  ├─ proposal.md
│  │  ├─ specs/<capability>/spec.md
│  │  ├─ design.md
│  │  ├─ tasks.md
│  │  ├─ review.md
│  │  └─ prototype/               # 可选
│  └─ archive/<change-id>/        # 归档后的变更（保留原始增量）
├─ AGENTS.md                      # 含 ACU 受管区块（已有 CLAUDE.md 时也写入）
└─ ...
```

根目录的 `GLOSSARY.md`、`docs/adr/` 与 `docs/agents/` 不属于 ACU 的工作流；ACU 的领域文档与约定都在 `acu/` 内。

技能安装位置因平台而异（例如 `.agents/skills/acu-*`、`.claude/skills/acu-*`、`.github/skills/acu-*`），见[跨平台安装指南](./installation.md)。

## 已实现行为速览

- **提交与推送分离**：`/acu-commit` 归档并创建一个本地提交，**不自动推送**；推送必须由用户另行显式运行 `/acu-push`。
- **只推送**：`/acu-push` 只执行普通推送；不创建 PR/MR、不自动合并、不删除分支，绝不 force push。
- **没有 `/acu-archive`**：归档由 `/acu-commit` 调用 `acu archive <change-id>` 完成，它是 CLI 子命令而不是入口技能。
- **状态与校验**：`acu status` / `acu validate` 只读；`acu status --json` 的顶层字段是 `version`、`ok`、`configured`、`changes`，每个变更是 `{ id, title, size, stage, tasks, next, reason }`。
- **不对接外部 issue tracker**：第一版不读写 GitHub Issues、Linear 等外部追踪器；变更与规范保存在仓库 Markdown 中。
- **ACU 有自己的目录**：状态、领域文档（`acu/GLOSSARY.md`、`acu/adr/`）、约定层（`acu/agents/`）与约定入口（ACU 受管区块）都归 ACU；仓库根目录的其它工作流文档保持原样。

## 相关文档

- [十个命令参考](../reference/skills/index.md)
- [工作流产物格式](../reference/artifacts.md)
- [完整示例走查](./example.md)
- [CLI 参考](./cli.md)
