# AI Coding Universe（ACU）

> 中文优先、跨 Agent 平台的 AI 编程工作流：每次变更独立立项，把需求写成简短的独立行为契约与任务，再带到测试先行、覆盖率与变异测试约束下的实现、两轴审核与归档提交。代码与测试是唯一事实源。

## 简介

AI Coding Universe（ACU）是一套遵循开放 Agent Skills 标准的技能包，配一个零第三方运行时依赖的 `acu` CLI 与中文 VitePress 文档站。当前源码提供十二个 `/acu-*` 入口技能，不绑定某一个 Agent 平台：同一份中文工作流可以安装到 DeepSeek Harness、Claude Code、Codex、Cursor、GitHub Copilot、Gemini CLI 与 OpenCode。

- **文件即状态**：需求、Spec、设计、任务、审核与归档全部保存在仓库的 Markdown 与 YAML 中，新会话读取文件即可继续；它们记录决策与证据，不高于代码事实。
- **每次变更独立**：每次行为变化都新开需求、独立 Spec 与新任务；不维护主规格，不合并和改写旧 Spec，不因“小改动”或“缺陷修复”而省略。
- **技能负责判断与对话，CLI 负责确定性操作**：十二个 `/acu-*` 技能是中文作业指导书；`acu validate`、`acu status`、`acu verification`、`acu verify`、`acu observe`、`acu check-decision`、`acu review-archive`、`acu reopen`、`acu archive` 负责校验、状态推断、验证状态与证据、真实执行、实际观察记录、已确认的检查登记决定、审核历史归档、不实任务重开与原样归档。
- **由你掌控节奏**：十二个入口都只由用户显式调用；每个阶段结束展示摘要、关键决定、待确认事项与下一步建议，并等待你确认。
- **默认安全**：不自动推进、不覆盖用户正文、不提交无关文件、不强制推送、不伪造检查结果。

## 核心概念

| 术语 | 含义 |
|---|---|
| 变更 | 一次有明确边界的需求或修改，位于 `acu/changes/<change-id>/`，有自己的提案、独立 Spec、任务、审核与可选设计。 |
| 需求记录（proposal） | 开启变更时的需求记录：为什么做、目标、预期结果、范围、约束与基线，位于 `proposal.md`；**不是**长期权威规格。 |
| 行为契约（Spec） | 本次变更独立的行为约定，位于 `acu/changes/<change-id>/spec.md`；不合并进任何主规格，实现后由代码与测试承载事实。 |
| 变更提案 | 开启变更时记录的动机、范围、预期结果、约束、规模、流程、跳过原因与基线，文件为 `proposal.md`。 |
| 缺陷修复变更 | 从异常日志或现象出发的独立变更路径；同样新建 `proposal.md`、`spec.md` 与 `tasks.md`，由 `/acu-bugfix` 定位根因、最小修复并保留回归保护，仍需审核与提交。 |
| 诊断记录 | 缺陷修复变更的持久证据 `diagnosis.md`：反馈回路、最小复现、假设与根因、修复与回归保护、验证与清理。 |
| 需求 | 本次 Spec 内带稳定编号 `REQ-<AREA>-<NNN>` 的可验证行为，只写外部可观察行为，并附“假如……那么……”验收场景；编号在本次文件内唯一，不跨变更合并。 |
| 设计 | 说明如何满足行为契约的独立文档 `design.md`：模块边界、接口、数据流、测试接缝、备选方案与风险。 |
| 任务清单 | 把本次 Spec 与可选设计拆成带稳定编号 `T1`、`T2`……、对应需求、依赖、覆盖率门槛、变异测试要求与验证标准的 `tasks.md`，并声明带稳定编号的验证项。 |
| 项目原则 | 项目级长期开发与协作准则，文件为 `acu/constitution.md`。 |
| 原型 | 为验证尚未确定的需求或设计问题而做的可丢弃试验品，放在变更的 `prototype/`，结论回写本次 Spec 或设计。 |
| 阶段闸门 | 每个阶段结束时的确认点：展示摘要与待决项，用户明确确认后才能进入下一阶段。 |
| 审核 | 从规范轴与质量轴检查本次变更差异，逐项核对验证项当前状态与真实证据，实际运行已配置检查，并在 `review.md` 分开记录已配置检查、补充验证与验证证据后给出“通过”或“阻塞”；复审先把上一轮完整报告归档到 `review-history/`，逐项核对旧阻塞编号的关闭情况。 |
| 归档 | 审核通过后把整个变更目录原样移动到 `acu/archive/<change-id>/`，不合并、不改写任何 Spec。 |

更完整的术语说明见仓库根目录的 `GLOSSARY.md`。

## 独立变更流程与缺陷修复路径

`/acu-discuss` 在需求收敛后建议规模与流程，由你确认：

| 规模 | 适用流程 |
|---|---|
| 小改动 | 需求讨论 → 规范设计（独立 Spec）→ 任务清单 → 实现 → 审核 → 提交 |
| 中等变更 | 需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交 |
| 大功能 | 需求讨论 → 原型（可选）→ 规范设计 → 任务清单 → 实现 → 审核 → 提交 |

规模只用于说明影响面和设计深度，**不能用来跳过 Spec 或任务清单**。每次变更都新建自己的 `proposal.md`、`spec.md` 与 `tasks.md`；`需求讨论`、独立 Spec 与任务清单是必经部分。测试任务必须写明覆盖率门槛（默认 **100%**）和变异测试要求。

普通缺陷另走一条**症状驱动**的独立路径：`/acu-bugfix` 接收异常日志、报错或现象描述，先建立能判定用户具体症状的反馈回路，再复现并最小化、证实根因、实施最小修复与回归保护；修复完成后仍由你显式调用 `/acu-review` 与 `/acu-commit`。它同样写入本次独立的 `proposal.md`、`spec.md` 与 `tasks.md`，并额外保留 `diagnosis.md`；若发现其实是新功能或需要大型重构，则回到 `/acu-discuss` 新开变更。

## 十二个入口技能

在 Agent 中显式输入对应命令：

| 入口 | 用途 | 主要产物 / 动作 |
|---|---|---|
| `/acu-init` | 初始化项目上下文：从仓库事实确认技术栈、检查命令与项目约定，并建立 ACU 自有目录 | `acu/config.yaml`、`acu/constitution.md`、`acu/agents/`、`acu/changes/`、`acu/archive/` 骨架、`AGENTS.md`（已有 `CLAUDE.md` 时也包括它）的 ACU 受管区块 |
| `/acu-discuss` | 按设计树逐轮提问，确认规模、流程与需求共识 | `acu/changes/<change-id>/proposal.md` |
| `/acu-spec` | 为本次变更写一份独立行为契约（需求编号与验收场景）；需要时写可选设计 | `spec.md`、可选 `design.md` |
| `/acu-prototype` | 可选：用最便宜的可丢弃原型验证不确定需求 | `prototype/` 与 `prototype/NOTES.md`，结论回写 |
| `/acu-tasks` | 把本次 Spec 与可选设计拆成有依赖、可独立验证的任务，写明覆盖率与变异测试要求 | `tasks.md`（任务与结构化验证项） |
| `/acu-implement` | 按任务顺序实现，行为变更默认测试先行，取得覆盖率与变异测试证据，更新复选框 | 代码、测试、更新后的 `tasks.md` |
| `/acu-implement-with-test` | 可选实现方式：一次只实现一个任务，测试不通过就修复重测，可用 `--max-rounds <N>` 限制每个任务的测试轮次 | 代码、任务测试、逐轮测试摘要、更新后的 `tasks.md` |
| `/acu-bugfix` | 从异常日志或现象描述出发，建立反馈回路、定位根因并最小修复，保留回归保护 | 缺陷修复变更的 `proposal.md`、`spec.md`、`tasks.md`、`diagnosis.md`、代码与回归测试 |
| `/acu-review` | 对本次变更差异做规范轴与质量轴审查，核对验证项状态与真实证据，实际运行已配置检查 | `review.md` |
| `/acu-commit` | 原样归档完整变更目录，在你确认后创建一个本地提交 | `acu/archive/`、本地 Git 提交 |
| `/acu-push` | 推送已提交的分支；首次推送设置 upstream | 远程分支更新（不创建 PR/MR） |
| `/acu-help` | 只读当前状态，说明活跃变更、可能阶段与下一步建议 | 无文件产物 |

当前实现的行为边界：

- `/acu-commit` **不自动推送**；需要用户另行显式运行 `/acu-push`。
- `/acu-push` 只执行普通推送：**不创建 PR/MR**、不自动合并、不删除分支，绝不 force push。
- 归档**没有独立的 `/acu-archive` 技能**：它由 `/acu-commit` 调用 `acu archive <change-id>` 完成。
- 第一版**不对接外部 issue tracker**（例如 GitHub Issues、Linear）。
- `disable-model-invocation: true` 只在支持该字段的平台被强制执行；其它平台依靠技能正文的最佳努力约束。

## 安装

前置条件：Node.js 20+、npm，以及一个能读取 `SKILL.md` 的 Agent 平台（见[跨平台安装指南](site/guide/installation.md)）。

在项目根目录运行：

```bash
npx ai-coding-universe init --agent dsh --yes
```

npm 包页面：<https://www.npmjs.com/package/ai-coding-universe>。也可以从源码构建后使用等价的本地入口：

```bash
npm ci --ignore-scripts
npm run build
node dist/cli.js init --agent dsh --yes
```

常用选项：

| 选项 | 说明 |
|---|---|
| `--agent <平台>` | 选择要安装的平台：`dsh`、`claude-code`、`codex`、`cursor`、`github-copilot`、`gemini-cli`、`opencode`，或 `all`。可重复指定或用逗号分隔。非交互环境必须提供。 |
| `--global` | 安装到当前用户主目录下的用户级技能目录（`~/.agents/skills/` 等），不改当前项目的 `acu/` 目录与入口指引。 |
| `--copy` | 默认行为：复制技能文件。 |
| `--link` | 尝试使用符号链接；系统不支持时自动回退为复制。 |
| `--yes` | 跳过“是否继续”的交互确认；不代替 `--agent`。 |

`init` 会把十二个 `acu-*` 技能安装到所选平台的标准技能目录，创建 `acu/changes`、`acu/archive` 目录骨架（不创建 `acu/specs/`），并把 ACU 受管区块写入 `AGENTS.md`（选择 `claude-code` 或已有 `CLAUDE.md` 时也写入 `CLAUDE.md`）。它**不会**初始化 Git，也不会生成业务脚手架或业务配置；`acu/config.yaml`、`acu/constitution.md` 与 `acu/agents/` 约定层由你在 Agent 中运行 `/acu-init` 后生成，`/acu-init` 也会补齐目录骨架并维护同一个受管区块。

替代安装方式：`npx skills add <owner>/<repo>`（按开放 Agent Skills 布局发现 `skills/acu-*/SKILL.md`，具体平台支持取决于该安装器），或把仓库的 `skills/acu-*` 手动复制到平台的技能目录。完整目录映射与兼容边界见[跨平台安装指南](site/guide/installation.md)。

升级已安装的技能：

```bash
acu update
```

它只刷新已安装的 ACU 技能与受管入口指引，不改 `acu/config.yaml`、`acu/constitution.md`、`acu/changes/` 或 `acu/archive/`；遗留 `acu/specs/` 也只读保留。

## 快速开始

1. 按上一节安装技能。
2. 在 Agent 中运行 `/acu-init`：确认项目名称、技术栈、检查命令与项目约定，生成 `acu/config.yaml`、`acu/constitution.md`、`acu/agents/work-items.md`（工作项约定）与 `acu/agents/domain.md`（领域文档读取规则），补齐 `acu/changes/`、`acu/archive/` 骨架（不再创建 `acu/specs/`），并把 ACU 受管区块写入 `AGENTS.md`（已有 `CLAUDE.md` 时也写入）。ACU 的领域文档是 `acu/GLOSSARY.md` 与 `acu/adr/`，按需产生，不在此阶段创建；仓库根目录的 `GLOSSARY.md` 与 `docs/adr/` 是其它工作流资料，ACU 不把它们当作自己的配置。初始化只记录长期适用的原则与约定：当前是否存在脚本、哪些检查尚未配置，只是会随实现变化的当前配置事实；`acu/config.yaml` 只登记当前经确认的现有命令，后续阶段每次从真实项目重新读取，已有并经确认的检查命令仍按原规则记录。
3. 运行 `/acu-discuss`：回答带推荐答案的逐轮问题，确认规模、流程与 `proposal.md`。
4. 每次变更都依次显式调用 `/acu-spec` → `/acu-tasks` → `/acu-implement` → `/acu-review` → `/acu-commit`；实现阶段也可以用 `/acu-implement-with-test` 按任务逐个执行测试-修复闭环（例如 `/acu-implement-with-test --max-rounds 3`）。需要时先用 `/acu-prototype`，提交后用 `/acu-push`。不存在提案后跳过 Spec/任务直接实现的路径。不确定下一步时运行 `/acu-help`。

如果手上是异常日志、报错或现象描述，可直接显式调用 `/acu-bugfix`（不要求根因已知）；它也会建立本次 `spec.md` 与 `tasks.md`，修复完成后由你确认并调用 `/acu-review` 与 `/acu-commit`。

在终端随时查看状态与校验：

```bash
acu status
acu validate --change <change-id>
acu status --json
acu verification --change <change-id> --json
acu verify --change <change-id> --item <V#>
acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--confirm]
acu check-decision --change <change-id> --candidate <candidate-id> --decision register --confirm
acu review-archive --change <change-id>
acu reopen --change <change-id> --task <T#> --reason "<原因>"
```

`acu status --json` 输出一个合法 JSON 文档，顶层字段是 `version`、`ok`、`configured`、`changes`；每个变更包含 `{ id, title, size, stage, tasks, next, reason, migration }`：

```json
{
  "version": 1,
  "ok": true,
  "configured": true,
  "changes": [
    {
      "id": "add-login",
      "title": "add-login",
      "size": "中",
      "stage": "规范设计",
      "tasks": null,
      "next": "/acu-spec",
      "reason": "每次变更都必须有独立的行为契约，但还没有 spec.md；请运行 /acu-spec 编写本次需求与验收场景，不合并或改写旧规格。",
      "migration": null
    }
  ]
}
```

早期阶段还没有任务清单时 `tasks` 为 `null`，否则为 `{ "done": 已完成数, "total": 任务总数 }`；提案未声明规模时 `size` 也可为 `null`。新流程中每次变更最终都必须有 `spec.md` 与 `tasks.md`。

旧活跃变更缺少新验证模型产物时，`stage` 为 `需要迁移`，`migration.required` 为 `true`，`migration.gaps` 逐项列出缺少的新格式验证项、当前证据或新格式审核，并把 `next` 指向补录阶段（`/acu-tasks`、`/acu-implement` 或 `/acu-review`）；没有旧格式痕迹时为 `null`。`acu validate` 报告 `migration.required`，`acu archive` 以 `archive.migration-required` 拒绝；旧任务勾选、旧文字通过、旧自动检查与旧报告只作为历史保留，不会升级为当前证据。旧格式当前审核可由 `acu review-archive --change <change-id>` 逐字节原样归档，随后再写带轮次的新审核；不会自动改写任何用户产物。

`acu verification --change <change-id> --json` 只读输出任务完成、当前验证通过、当前证据、历史引用、检查登记、迁移需求与验证阻断。顶层字段是 `version`、`ok`、`changeId`、`taskCompletion`、`currentlyVerified`、`verificationItems`、`evidence`、`checkRegistration`、`verificationBlocks`、`migration`、`review`：`ok` 只表示读取是否成功，`currentlyVerified` 只表示必需验证项当前是否都有适用且满足标准的实际证据；任务复选框驱动的 `taskCompletion` 不能代替它，未决检查登记仍以 `verification.registration-gap` 阻断任务完成。每个验证项声明 `requiredEvidence`（`execution-record` 或 `observation-evidence`）、`command`、`passCriteria`、关联的 `tasks` 与 `requirements`、环境维度、观察方式、`requiresUserConfirmation`、逐条 `prerequisites`（已满足 / 缺失 / 未知，只列环境变量名与缺失名称）与 `prerequisiteStatus`，并给出 `status`（`not-run` / `passed` / `failed` / `stale`）、`currentEvidence`（`E#` 或 `O#`）、`evidenceHistory` 与 `hasAcceptedSuccess`（是否曾取得可接受的通过证据，不看当前是否过期；任务完成校验使用）；`evidence` 按时间列出全部执行记录（`command`、`exitCode`、`outcome`、`startedAt`、`endedAt` 等）与观察证据（`observer`、`operation`、`outcome`、`observedAt`、`recordedAt`、`userConfirmed`、`confirmedAt` 等），以及附件、`applicable` 与 `current`；`review` 给出当前审核的 `{ exists, valid, verdict, round, legacyFormat, history }`，其中 `history` 是 `{ round, file }` 历史轮次引用，工作台不再自行解析 `review.md`；环境变量缺失形成 `verification.prerequisites-missing`，待用户确认形成 `verification.confirmation-required`。需要用户确认的验证项只有带用户明确确认的观察证据才能通过，工具执行记录不能绕过；`acu validate` 拒绝“需要用户确认：是”却不接受观察证据的组合。`checkRegistration` 的 `candidates` / `gaps` / `decisions` 只报告已声明工具执行验证实际引用且能映射到检查键的脚本候选、未决登记缺口与保留的用户决定，并给出检查键、当前/候选命令、适用验证项与差异，无关脚本不会形成要求。`migration` 为 `{ version, required, gaps }`，旧活跃变更缺少新模型产物时 `required` 为 true 并逐项列出 `verification-items`、`current-evidence`、`review` 缺口；新格式变更或已用 `verification.md` 补录声明的变更不会误报；存在验证阻断或仍需要迁移时 `verification` 仍输出完整状态，但退出码为 `1`；都成立时为 `0`。`acu status` 使用同一份状态，任何验证阻断（包括审核后输入变化导致证据过期、审核结论/轮次不再成立）都会停止给出 `/acu-commit`。环境变量只报告名称，绝不记录或输出变量值。

`acu verify --change <change-id> --item <V#> [--attach <path>]... [--json]` 真实启动该验证项声明的 `命令：`，成功和失败都写入 `acu/changes/<change-id>/evidence/executions/E<N>.json`，记录验证项、实际命令、工作目录、退出码、起止时间与输入指纹。默认不保存环境变量值与完整输出；只有显式 `--attach` 的文件才复制到 `evidence/attachments/E<N>/`。证据编号在命令开始前用独占创建写入 `evidence/slots/E<N>` 持久预留，两个并发取证不会取得同一编号；成功提交后预留保留，即使没有附件也不会复用该编号，已有记录与旧附件目录仍计入占用。崩溃遗留的预留只占用旧编号，后续调用继续向上分配，不会被永久阻塞。附件名按大小写不敏感方式唯一，写入使用独占创建，失败只清理本次调用创建的文件并释放自己的预留，绝不覆盖或删除已有历史附件或其它预留，也不会在记录写入失败时删除已被成功证据引用的附件。输入指纹在**命令开始前**采集并绑定该状态；命令运行中改写的实现文件不会算进被验证的输入，运行后输入变化会使证据不适用于当前状态（过期阻断）。输入指纹覆盖除**仓库根** `acu/` 记账目录外的相关项目文件（实现、测试、依赖、构建配置等，包括包内嵌套的 `acu` 目录）、验证项定义、适用命令与项目已登记的检查命令；相关输入变化后旧记录成为历史，验证项状态变为证据过期，修改任务勾选、审核报告或旧证据本身不会使证据过期。验证项的 Markdown 语法与示例见[任务模板](skills/acu-tasks/references/tasks-template.md)；每次变更都在 `tasks.md` 的 `## 验证项` 区声明。`verification.md` 仅用于兼容旧的活跃变更，不是新变更的入口，声明本身不代替证据。

`acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--at <ISO 8601>] [--attach <path>]... [--confirm] [--json]` 记录实际观察证据到 `acu/changes/<change-id>/evidence/observations/O<N>.json`：含验证项、观察者（代理实际观察或用户观察）、操作、结果、时间、用户确认状态、输入指纹与附件引用。代理与用户观察明确区分；`需要用户确认：是` 的验证项只有带用户确认（`--confirm`，记录 `userConfirmed: true`）的当前观察才算通过，且确认要求独立于证据方式——工具执行记录与未确认观察都不能让这样的验证项当前通过，`acu validate` 拒绝“需要用户确认：是”却不接受观察证据的组合。外部环境前提中的 `环境变量 <NAME>` 只按名称检查是否存在，绝不记录变量值；前提缺失时 `acu verify` 与 `acu observe` 都拒绝且不写记录，本地桩测试或风险接受不能替代真实外部验收。外部验收必须是独立任务（任务下写 `环境：外部`），不能藏在普通实现任务里。

`acu check-decision --change <change-id> --candidate <candidate-id> --decision <register|not-applicable> --confirm [--json]` 是记录用户已明确确认结果的非交互入口，不询问用户，也不得在未获明确确认时调用。只有 `--decision register --confirm` 才把 `checks.<checkKey>` 差量更新为候选命令；`not-applicable` 只关闭该候选的当前登记缺口，不改配置也不解除真实验证义务，后续脚本、命令或验证项改变会重新评估。决定追加保存在 `acu/changes/<change-id>/check-decisions.json`，含决定前后命令、适用验证项、决定内容、时间与范围指纹；更完整的字段、状态与错误说明见[CLI 参考](site/guide/cli.md)。

审核报告是当前最新一轮；复审前运行 `acu review-archive --change <change-id> [--json]`，把当前 `review.md` 原样移动到 `acu/changes/<change-id>/review-history/001.md`、`002.md`……，已有历史文件从不覆盖。随后写新一轮报告：`- 轮次：N`、阻塞项稳定编号 `B1：`、`B2：`……（新问题用从未使用过的更大编号，同一问题回归沿用原编号），以及 `## 旧阻塞关闭核对`——上一轮每个新格式阻塞都必须逐项写「已关闭」或「未关闭」并给出具体 `证据：`。`acu validate` 拒绝漏项、含糊证据（如只写“已处理”）、重复/非法编号、历史缺失与轮次回退；审核自身与校验只读旧报告，不修改、覆盖或删除 `review-history/`。顺序固定为**先归档、再撰写、最后校验**。旧格式当前审核属于需要迁移的旧活跃变更：保留旧报告原文与旧结论，不为其补写轮次、编号或改成通过；用 `acu review-archive` 原样保留后，由新报告重新独立核对当前证据。审核只报告问题：已勾选任务实际未完成或验证不实时，只在阻塞项中用「不实任务：T#；关联验证项：V#」明确关联被质疑任务与验证项，不取消任务勾选、不自行新增任务；仅证据过期时只写验证项阻塞，不写「不实任务：」。

用户再次显式调用 `/acu-implement` 后，实现阶段可依据**最新**审核用 `acu reopen --change <change-id> --task <T#> --reason "<原因>"` 重开被质疑任务及依赖它且已完成的全部后续任务（未依赖它的已完成任务保持完成）。命令在 `acu/changes/<change-id>/reopens.json` 追加记录，包含原因、审核轮次与阻塞编号、目标任务/受影响任务与时间；不修改旧证据、旧审核或旧历史，不新增任务，仅证据过期时不能作为重开依据。需要新的修复或回归工作时仍须经 `/acu-tasks` 由用户确认增加任务。

归档由 `/acu-commit` 调用，也可以手动执行：

```bash
acu archive <change-id>
```

它只在 `review.md` 结论为“通过”、当前验证通过且没有验证阻断、没有未完成的迁移需求、独立 `spec.md` 与 `tasks.md` 合法且任务全部完成、审核历史关系合法时执行：把整个变更目录**原样移动**到 `acu/archive/<change-id>/`，不创建或修改主规格，也不合并 Spec。`acu validate` 与 `acu archive` 会用统一计算的验证状态核对审核报告引用的验证项状态与当前证据编号；`acu validate` 还拒绝“任务已勾选完成但关联验证项从未取得可接受成功证据”，但完成后输入变化导致证据过期仍保留任务完成状态。证据、配置或输入在审核后变化时，旧审核不再有效。任何失败都不移动目录。`acu validate`、`acu status`、`acu verification`、`acu verify`、`acu observe`、`acu check-decision`、`acu review-archive`、`acu reopen`、`acu archive` 均支持 `--json`。

## 文档站

在线文档站：**<https://zhimolaog.github.io/ai-coding-universe/>**（GitHub Pages）。

文档站源码在 `site/`，也可以本地构建和阅读：

```bash
npm run docs:dev          # 本地预览
npm run docs:build        # 构建静态站点到 site/.vitepress/dist
npm run docs:preview      # 预览构建产物
npm run check:docs-links  # 离线检查站内链接与导航
```

阅读入口：

- [快速开始](site/guide/quick-start.md)
- [工作流总览](site/guide/workflow.md)
- [十二个命令参考](site/reference/skills/index.md)
- [工作流产物格式](site/reference/artifacts.md)
- [跨平台安装指南](site/guide/installation.md)
- [完整示例走查](site/guide/example.md)
- [CLI 参考](site/guide/cli.md)
- [第一版范围与后续计划](site/guide/scope.md)
- [致谢与灵感来源](site/guide/acknowledgements.md)

VitePress 默认使用 `base: /ai-coding-universe/` 以适配 GitHub Pages 子路径部署；本地也可以用环境变量 `DOCS_BASE=/` 覆盖。仓库提供 `.github/workflows/pages.yml`：在 `main` 推送或手动触发时先运行 CI，再以 `DOCS_BASE=/ai-coding-universe/` 构建并用 GitHub 官方 Pages actions 部署。文档站已通过 GitHub Pages 上线：<https://zhimolaog.github.io/ai-coding-universe/>。部署与发布步骤见[发布与部署说明](docs/releasing.md)。

## 开发

```bash
npm test                 # 先构建 CLI，再运行全部测试（含文档契约测试）
npm run test:coverage    # 覆盖率门禁：默认 100%（本次统计 src/core/spec.ts）
npm run test:mutation    # Stryker 变异测试：src/core/spec.ts，通过门槛 99%
npm run typecheck
npm run lint
npm run build
npm run docs:build
npm run check:docs-links
npm run check:skills     # 技能格式与契约校验
npm run check:pack       # 校验 npm pack 的文件清单
npm run ci               # 按 CI 顺序执行以上全部检查
```

文档契约测试位于 `tests/docs-contract.test.mjs`，覆盖 README、文档结构、十二个技能参考、安装映射、MIT 许可证、致谢、第一版边界、站内链接，以及示例产物经当前 CLI 校验与原样归档后的结果。

测试质量规则与本次门槛见[测试与质量门禁](docs/testing.md)：**覆盖率默认 100%**，变异测试必须真实运行并写明范围、通过标准与存活变异体结论。`test:coverage` 对行为契约核心模块 `src/core/spec.ts` 强制语句、分支、函数、行覆盖率均为 100%；`test:mutation` 在同一模块上使用 Stryker 与聚焦测试，通过门槛为 99%。覆盖率门槛可用 `ACU_COVERAGE_MIN` 显式覆盖，但低于默认值时必须在任务/审核证据中说明原因。CI（含并行发布预检）都会执行覆盖率与变异测试。

CI、GitHub Pages 部署与 npm 发布所需的配置和步骤见[发布与部署说明](docs/releasing.md)。文档站与 npm 包均已上线：<https://www.npmjs.com/package/ai-coding-universe>。

## 许可证

MIT，见 [LICENSE](LICENSE)。Copyright (c) 2026 ZhimolaoG。

## 致谢与灵感来源

ACU 的文本、模板、技能与代码是为中文工作流**原创中文重写**的，不是对下列项目的复制、翻译或分支。它们分别启发了 ACU 的不同部分：

- [Matt Pocock Skills](https://github.com/mattpocock/skills)：启发了需求拷问、领域建模、测试先行、两轴审查与缺陷诊断（反馈回路、假设证伪、回归保护）的工程纪律，以及渐进披露的技能组织方式。
- [OpenSpec](https://github.com/Fission-AI/OpenSpec)：启发了“变更提案 + 行为契约 + 归档”的思路；ACU 现在采用独立 Spec，不维护主规格、不合并 Spec。
- [GitHub Spec-Kit](https://github.com/github/spec-kit)：启发了项目原则、规格、设计与任务之间的可追溯链路。

详见[致谢与灵感来源](site/guide/acknowledgements.md)。

## 第一版范围与后续计划

当前版本聚焦中文优先、可移植的十二个入口技能与轻量 CLI，**不包含**：

- `/acu-mvp`
- `/acu-pr`
- 独立的 `/acu-archive` 入口技能
- 外部 issue tracker 集成（例如 GitHub Issues、Linear）
- 各平台专属插件包或 vendor manifest
- 服务器、Web UI 或后台任务运行器
- 自动模式
- 英文文档

完整清单与后续方向见[第一版范围与后续计划](site/guide/scope.md)。
