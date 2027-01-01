# 快速开始

本页带你在几分钟内安装 ACU、初始化项目，并开始第一次需求讨论。所有命令都可以在项目根目录直接执行；`<...>` 表示需要你替换的值。

## 前置条件

- Node.js 20 或更高版本与 npm。
- 一个支持 Agent Skills 的 Agent 平台。DeepSeek Harness、Claude Code、Codex、Cursor、GitHub Copilot、Gemini CLI、OpenCode 已内置目录映射；其它平台可以手动复制，见[跨平台安装指南](./installation.md)。
- 一个 Git 仓库（推荐）。没有 Git 也能使用工作流，但 `/acu-commit` 需要 Git 才能创建本地提交。

## 1. 安装技能

在项目根目录运行：

```bash
npx ai-coding-universe init --agent dsh --yes
```

::: tip npm 包
`ai-coding-universe` 已发布到 npm：<https://www.npmjs.com/package/ai-coding-universe>。上面的 `npx` 命令可以直接使用。
:::

- 把 `dsh` 换成你要使用的平台标识，或使用 `--agent all` 安装全部内置平台；`--agent` 可以重复指定，也可以用逗号分隔多个标识。
- 默认安装到项目级目录并复制文件。`--global` 安装到用户级目录，`--copy` 是默认行为，`--link` 才尝试符号链接（失败时自动回退为复制），`--yes` 跳过“是否继续”的确认。
- 非交互环境（例如脚本或 CI）必须显式传入 `--agent`，否则命令以用法错误退出，不会挂起等待输入。
- `init` 还会创建 `acu/changes`、`acu/archive` 目录骨架（不创建 `acu/specs/`），并把 ACU 入口指引写入 `AGENTS.md` 的受管区块（选择 `claude-code` 或已有 `CLAUDE.md` 时也会写入 `CLAUDE.md`）。它不会初始化 Git，也不会生成业务代码或业务配置。

完整的平台目录映射与手动复制方式见[跨平台安装指南](./installation.md)。

## 2. 在 Agent 中初始化项目

在项目根目录打开你的 Agent，显式输入：

```text
/acu-init
```

`/acu-init` 会先读取仓库事实（包清单、锁文件、测试与 lint 配置等），再逐项请你确认项目名称、技术栈、检查命令与项目约定，最后生成：

- `acu/config.yaml`：版本、语言、项目名称与摘要、可选的 `test` / `typecheck` / `lint` / `build` 检查命令，以及约定列表。
- `acu/constitution.md`：项目级开发与协作原则。
- `acu/agents/work-items.md` 与 `acu/agents/domain.md`：写给后续 Agent 的仓库约定——工作项是 `acu/changes/<change-id>/` 的变更，状态由 `acu status` 推断；领域文档是 `acu/GLOSSARY.md` 与 `acu/adr/`。
- `AGENTS.md` 中的 ACU 受管区块 `<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->`（已有 `CLAUDE.md` 时也写入）：导航到 `acu/` 与上面的约定文档。
- `acu/changes/`、`acu/archive/` 目录骨架（空目录用 `.gitkeep` 保留）；不创建遗留的 `acu/specs/`。

`acu/GLOSSARY.md` 与 `acu/adr/` 按需产生，不会在初始化阶段创建。写入前它会展示候选内容并等你确认；不存在可用的测试命令时不会编造，也不会把这种当前状态写成长期原则。初始化只记录长期适用的原则与约定：当前是否存在包清单、脚本或检查配置，只是会随实现变化的当前配置事实；`acu/config.yaml` 只登记当前经确认的现有命令，后续阶段每次从真实项目重新读取，已有并经确认的检查命令仍按原规则记录。`/acu-init` 也会补齐项目级安装本来会创建的目录骨架与受管区块，所以只装了技能的仓库也可以从这一步开始。

## 3. 讨论第一个需求

显式输入：

```text
/acu-discuss
```

`/acu-discuss` 会读取仓库现状与当前代码，然后按设计树逐轮提出当前可回答的全部问题，每题带推荐答案。问题收敛后，它会建议规模（仅用于说明影响面与设计深度）并请你确认。**每次变更都独立立项**，并在写入 `acu/changes/<change-id>/proposal.md` 前确认变更 ID、范围、基线提交与需求共识。

结束时它会展示阶段闸门摘要并停下，不会自动调用下一个技能。

如果手上是异常日志、报错或现象描述，也可以直接显式输入：

```text
/acu-bugfix
```

它不要求根因已知，也不需要先经过 `/acu-discuss`，但**同样必须新建本次独立的 `spec.md` 与 `tasks.md`**。`/acu-bugfix` 会建立或接续缺陷修复变更，先建立能判定用户具体症状的反馈回路，再复现、最小化、证实根因、实施最小修复并保留回归保护；过程与证据记录在 `acu/changes/<change-id>/diagnosis.md`。它停在阶段闸门，修复后仍需你显式调用 `/acu-review` 与 `/acu-commit`。

## 4. 按流程继续，由你显式调用每一步

| 你确认的规模 | 典型流程 |
|---|---|
| 小改动 | 需求讨论 → 规范设计（独立 Spec）→ 任务清单 → 实现 → 审核 → 提交 |
| 中等变更 | 需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交 |
| 大功能 | 需求讨论 → 原型（可选）→ 规范设计 → 任务清单 → 实现 → 审核 → 提交 |
| 缺陷修复 | `/acu-bugfix`（产出独立 Spec 与任务、诊断记录）→ 审核 → 提交 |

例如中等变更：

```text
/acu-spec       → 本次独立 spec.md 与可选 design.md
/acu-tasks      → tasks.md（需求引用、覆盖率门槛、变异测试要求）
/acu-implement  → 测试先行的实现，取得覆盖率与变异测试证据，更新任务复选框
# 或按任务逐个执行测试-修复闭环（可选轮次上限）：
/acu-implement-with-test --max-rounds 3
/acu-review     → review.md（规范轴、质量轴、已配置检查、补充验证、验证证据与外部/观察验收）
/acu-commit     → 原样归档整个变更目录，不合并 Spec；确认后创建本地提交
```

`/acu-implement-with-test` 与 `/acu-implement` 二选一即可：它一次只实现一个任务，测试不通过先诊断修复再重测，测试通过才进入下一项；`--max-rounds <N>` 按任务独立限制测试轮次，省略时持续修复直至通过，轮次耗尽则停下且不勾选当前任务。

提交后若需要推送，再由你显式运行 `/acu-push`。它只执行普通推送，不创建 PR/MR，不自动合并，不删除分支。

不确定下一步该用哪个技能时，运行 `/acu-help`；它只读当前状态并给出建议。

## 5. 查看状态与校验

```bash
acu status
acu validate --change <change-id>
acu status --json
acu verification --change <change-id> --json
acu verify --change <change-id> --item <V#>
acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--confirm]
```

- `acu status` 列出活跃变更、标题、规模、任务进度、阶段与下一步建议，不写任何文件。
- `acu validate --change <change-id>` 校验配置、提案、已存在的诊断记录、行为契约、任务清单与审核报告；`--json` 输出中的问题带稳定的 `code`、`file`、`message`，可得时还有 `line` 与 `changeId`。
- `acu status --json` 的顶层字段为 `version`、`ok`、`configured`、`changes`，每个变更包含 `id`、`title`、`size`、`stage`、`tasks`、`next`、`reason`。
- `acu verification --change <change-id> --json` 只读输出 `version`、`ok`、`changeId`、`taskCompletion`、`currentlyVerified`、`verificationItems`、`evidence`、`verificationBlocks`；它区分任务完成与当前验证通过，给出每个验证项的 `status`（`not-run` / `passed` / `failed` / `stale`）、当前证据与历史引用，存在验证阻断时以 `1` 退出。
- `acu verify --change <change-id> --item <V#>` 真实运行验证项声明的 `命令：`，成功与失败都保存为 `acu/changes/<change-id>/evidence/executions/E<N>.json`；相关输入变化后旧记录保留为历史、证据过期。默认不保存环境变量值与完整输出，只有显式 `--attach <path>` 的文件才复制为附件。
- `acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--at <ISO 8601>] [--attach <path>]... [--confirm]` 记录真实观察证据到 `evidence/observations/O<N>.json`，含观察者、操作、结果、时间、用户确认与附件引用；代理观察与用户观察明确区分，`需要用户确认：是` 的签收只有在用户确认（`--confirm`）后才成立。外部前提中的 `环境变量 <NAME>` 只按名称检查，绝不记录变量值；缺失时状态列出缺少的变量名并保持未运行，测试桩、手写通过与风险接受不能替代真实外部验收。

归档由 `/acu-commit` 调用 `acu archive <change-id>` 完成，没有独立的 `/acu-archive` 技能：

```bash
acu archive <change-id>
```

它只在审核结论为“通过”、当前验证通过且没有验证阻断、独立 `spec.md` 与 `tasks.md` 合法、任务全部完成且校验通过时执行：将整个变更目录**原样移动**到 `acu/archive/<change-id>/`，不创建或修改主规格，也不合并 Spec；审核后证据、配置或输入变化会停止归档。

## 接下来

- 阅读[工作流总览](./workflow.md)理解每个阶段的闸门与职责。
- 对照[完整示例走查](./example.md)看一个中等变更的完整产物与对应关系。
- 需要查选项时看 [CLI 参考](./cli.md) 与[命令参考](../reference/skills/index.md)。
- 安装到其它平台看[跨平台安装指南](./installation.md)。

本页属于 ACU 文档站。在 ACU 仓库根目录运行 `npm run docs:dev` 可以本地预览，运行 `npm run docs:build` 可以构建静态站点，再用 `npm run docs:preview` 查看构建产物。
