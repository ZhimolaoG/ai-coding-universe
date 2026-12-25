---
name: acu-init
description: "【仅用户显式调用】ACU 初始化（/acu-init）：从仓库事实出发确认技术栈、检查命令与项目约定，生成或更新 acu/config.yaml、acu/constitution.md、acu/agents/ 约定层与 ACU 受管入口区块，并建立 acu/ 目录骨架。"
disable-model-invocation: true
license: MIT
---

# ACU 初始化（/acu-init）

仅由用户显式输入 `/acu-init` 时执行。这个阶段只建立或修订 ACU 自己的项目上下文（`acu/` 目录与入口文件的 ACU 受管区块），不写业务功能、不搭脚手架、不替用户推进到下一阶段。

## 适用条件

- 用户显式调用 `/acu-init`，希望为当前仓库建立或修订 ACU 工作流上下文。
- 首次初始化：`acu/config.yaml`、`acu/constitution.md` 与 `acu/agents/` 都不存在（只有入口文件里的 ACU 受管区块也算首次初始化）。
- 更新模式：`acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 等已有本技能的产物；先展示现状，只应用用户确认的修改。
- 不适用：安装技能（由用户在终端运行 `npx ai-coding-universe init` 或通过平台安装）、需求讨论、规范设计与实现。

## 必读文件

每次运行都从磁盘读取当前状态，不依赖之前的聊天记录：

1. 工具链事实（只读存在的文件）：`package.json` 及 `scripts`、锁文件（`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、`bun.lock`、`bun.lockb`）、`pyproject.toml`、`requirements*.txt`、`Cargo.toml`、`go.mod`、`composer.json`、`*.csproj`、`*.sln`、`pom.xml`、`build.gradle*`、`Makefile`、`.editorconfig`、lint/格式化/测试配置、CI 配置。
2. 现有 ACU 产物：`acu/config.yaml`、`acu/constitution.md`、`acu/agents/`、`acu/GLOSSARY.md`、`acu/adr/`，以及 `acu/specs/`、`acu/changes/`、`acu/archive/` 的目录结构与已有文件清单（这些文件本阶段不修改）。
3. 说明文档：`AGENTS.md`、`CLAUDE.md`、`README*`，以及用户提到的其它文档。
4. Git 事实：只运行只读查询（例如 `git rev-parse --is-inside-work-tree`、`git status --short`），不要自动 `git init`、切换分支或提交。

## 步骤

### 1. 先读仓库事实

- 归纳语言与版本、技术栈/框架、包管理器、已有测试、类型检查、lint 与构建入口、目录约定、代码风格、Git 状态。
- 候选检查命令必须来自清单或真实配置；不确定时向用户核对，不编造命令，也不声称未运行的检查已通过。
- 若当前目录不是 Git 仓库：先问用户“当前目录不是 Git 仓库，是否先运行 `git init`？”。得到明确同意后才运行 `git init`；用户拒绝则继续，并在摘要中注明本项目暂不以 Git 提交为基线。
- 若 `acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 已经存在：进入**更新模式**。先完整展示现有内容与建议差异；未经用户确认不得覆盖、清空或重写任何已有内容。入口文件里已有 ACU 受管区块（例如来自 `acu init`）时，按第 3–4 步的受管区块规则原位刷新；只有区块、还没有其它产物时仍属首次初始化。
- ACU 的领域文档位于 `acu/GLOSSARY.md` 与 `acu/adr/`，按需产生，本阶段不创建、不修改；读不到就静默跳过，不当作错误。仓库根目录的 `GLOSSARY.md`、`docs/adr/`、`docs/agents/` 属于其它工作流，ACU 不读也不写。

### 2. 向用户确认项目事实与约定

先列出探测到的事实，再逐项请用户确认或修正。给每个问题附上基于仓库事实的推荐答案，等待回答后再写文件：

- 项目名称、一句话摘要、文档与交流语言（默认 `zh-CN`）。
- 语言、技术栈与包管理器。
- 检查命令：测试、类型检查、lint、构建。只登记当前经用户确认真实存在的命令；确实没有的项保持未配置，不写入空字符串或猜测的命令。检查配置是当前配置事实，不写进长期原则或项目约定。
- 项目约定：文档语言、代码风格、提交规则、目录边界、测试要求、依赖策略、安全与隐私要求，以及用户指定的其他长期原则。长期原则只写长期适用的要求，不记录当前是否存在 `package.json`、脚本或检查配置等会随实现变化的事实。
- `acu/` 是 ACU 自己的目录：项目配置、原则、领域文档、约定层与全部变更产物都在里面；其它工作流的目录各有主人。
- 若用户回答与仓库事实冲突，复述冲突并请用户裁决，不要自行选一个。

### 3. 展示候选产物并等待确认

- 按 `references/config-template.md` 生成完整的候选 `acu/config.yaml`，按 `references/constitution-template.md` 整理 `acu/constitution.md` 的候选内容或改动点；候选原则不包含会随实现过期的当前仓库负事实。
- 按 `references/work-items-template.md` 生成候选 `acu/agents/work-items.md`，按 `references/domain-template.md` 生成候选 `acu/agents/domain.md`。
- 按 `references/entry-block-template.md` 生成 ACU 受管区块，并把代码块里的 `{{ENTRY_SKILLS}}` 替换为当前已安装的 ACU 入口技能清单（`/acu-…`，每个名字加反引号、用顿号分隔）；说明写入方式：`AGENTS.md` 总写；已有 `CLAUDE.md` 时也写 `CLAUDE.md`；两个都不存在时创建 `AGENTS.md`。已有同一对 `<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->` 标记时只替换标记之间的内容；标记缺失一半、重复或顺序颠倒时停下请用户手工修复。
- 列出要确保存在的目录骨架：`acu/specs/`、`acu/changes/`、`acu/archive/`（空目录用 `.gitkeep` 保留）。
- 在对话中展示全部候选文件内容或差异、将写入的路径，明确询问是否写入。
- 只有用户明确确认后才写文件。更新模式只改用户确认的字段和章节；未提及的配置、原则、约定层以及所有规范、变更、归档内容保持原样。
- 不写 `docs/agents/`，不写 `## Agent skills` 区块，不生成 `triage-labels.md` 或任何 triage 标签表（ACU 没有 triage 阶段）。

### 4. 写入、校验并如实报告

- 写入 `acu/config.yaml`，结构必须满足：合法 YAML 顶层映射；`version` 为整数 `1`；`language` 为非空字符串；`project.name` 与 `project.summary` 为非空字符串；`checks` 可选，仅含非空字符串的 `test`、`typecheck`、`lint`、`build`；`conventions` 可选，为字符串数组。
- 写入 `acu/constitution.md`，使用中文写出经用户确认的项目原则。
- 写入 `acu/agents/work-items.md` 与 `acu/agents/domain.md`；它们是写给后续 Agent 阅读的仓库约定，不参与 `acu validate`。
- 按 `references/entry-block-template.md` 把 ACU 受管区块写入 `AGENTS.md`；已有 `CLAUDE.md` 时也写入 `CLAUDE.md`。只动标记之间的内容，标记外的已有正文逐字节保持。
- 确保 `acu/specs/`、`acu/changes/`、`acu/archive/` 存在；目录为空时写入 `.gitkeep`。
- 只创建或更新上述文件（必要时创建 `acu/`、`acu/agents/`、`acu/specs/`、`acu/changes/`、`acu/archive/` 目录）。不创建 `acu/GLOSSARY.md`、`acu/adr/`；不生成示例应用、业务源码、依赖、构建脚本或任何业务脚手架，不改业务代码和锁文件。
- 校验：先解析本地 CLI，再按 `references/entry-block-template.md` 中的规则运行 `validate`（查看根 `package.json` 的 `bin` 中 `acu` 入口与 `node_modules/.bin/acu`）；只有本地入口不存在时才用 `npx --yes ai-coding-universe validate` 回退。若 CLI 仍不可用，按上面的规则手工检查全部在场所写内容，并明确告诉用户“未运行 acu validate”。出现错误时修正并重跑，直到通过或明确报告剩余问题。
- 检查配置是会变化的当前配置事实：后续阶段每次从真实项目重新读取，未配置的检查只作为当时的配置事实如实标注，不描述成项目永久状态，也不得伪造结果。已有并经确认的检查命令仍记录在 `acu/config.yaml` 中。

## 产物

- `acu/config.yaml`：字段、合法值与完整示例见 `references/config-template.md`。
- `acu/constitution.md`：中文项目原则，模板与取舍提示见 `references/constitution-template.md`。
- `acu/agents/work-items.md`：ACU 工作项（变更）在哪里、状态怎么读、怎么查看与推进；模板见 `references/work-items-template.md`。
- `acu/agents/domain.md`：ACU 领域文档（`acu/GLOSSARY.md`、`acu/adr/`）的读取规则；模板见 `references/domain-template.md`。
- `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）中的 ACU 受管区块 `<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->`：把后续 Agent 导航到 `acu/` 与 `acu/agents/`；模板见 `references/entry-block-template.md`。
- `acu/specs/`、`acu/changes/`、`acu/archive/` 目录骨架（空目录用 `.gitkeep` 保留）。

## 阶段闸门摘要

完成写入与校验后，向用户展示以下摘要并等待用户确认，不要调用下一个技能：

- 完成了什么：创建或更新了哪些文件与目录（含入口文件）、是否执行了 `git init` 及结果、是否运行了 `acu validate`。
- 关键决定：语言、技术栈、包管理器、重要约定与当前已配置的检查命令；哪些检查项当前未配置只作为当前配置事实展示，不写成长期原则或项目约定。
- 待确认事项：未回答的问题、未采纳的建议、剩余警告。
- 下一阶段建议：有新需求时 `/acu-discuss`（提出需求并开始需求讨论）；已有异常日志或现象描述时 `/acu-bugfix`；由用户确认后自行调用。
