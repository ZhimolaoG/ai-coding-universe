---
name: acu-init
description: "【仅用户显式调用】ACU 初始化（/acu-init）：从仓库事实出发确认技术栈、检查命令与项目约定，生成或更新 acu/config.yaml 和 acu/constitution.md。"
disable-model-invocation: true
license: MIT
---

# ACU 初始化（/acu-init）

仅由用户显式输入 `/acu-init` 时执行。这个阶段只建立或修订 ACU 的项目上下文，不写业务功能、不搭脚手架、不替用户推进到下一阶段。

## 适用条件

- 用户显式调用 `/acu-init`，希望为当前仓库建立或修订 ACU 工作流上下文。
- 首次初始化：`acu/config.yaml` 或 `acu/constitution.md` 尚不存在。
- 更新模式：任一文件已存在；先展示现状，只应用用户确认的修改。
- 不适用：安装技能（由用户在终端运行 `npx ai-coding-universe init` 完成）、需求讨论、规范设计与实现。

## 必读文件

每次运行都从磁盘读取当前状态，不依赖之前的聊天记录：

1. 工具链事实（只读存在的文件）：`package.json` 及 `scripts`、锁文件（`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、`bun.lock`、`bun.lockb`）、`pyproject.toml`、`requirements*.txt`、`Cargo.toml`、`go.mod`、`composer.json`、`*.csproj`、`*.sln`、`pom.xml`、`build.gradle*`、`Makefile`、`.editorconfig`、lint/格式化/测试配置、CI 配置。
2. 现有 ACU 产物：`acu/config.yaml`、`acu/constitution.md`，以及 `acu/specs/`、`acu/changes/`、`acu/archive/` 的目录结构与已有文件清单（这些文件本阶段不修改）。
3. 领域与说明文档：`GLOSSARY.md`、`docs/adr/`、`AGENTS.md`、`CLAUDE.md`、`README*`。
4. Git 事实：只运行只读查询（例如 `git rev-parse --is-inside-work-tree`、`git status --short`），不要自动 `git init`、切换分支或提交。

## 步骤

### 1. 先读仓库事实

- 归纳语言与版本、技术栈/框架、包管理器、已有测试、类型检查、lint 与构建入口、目录约定、代码风格、Git 状态。
- 候选检查命令必须来自清单或真实配置；不确定时向用户核对，不编造命令，也不声称未运行的检查已通过。
- 若当前目录不是 Git 仓库：先问用户“当前目录不是 Git 仓库，是否先运行 `git init`？”。得到明确同意后才运行 `git init`；用户拒绝则继续，并在摘要中注明本项目暂不以 Git 提交为基线。
- 若 `acu/config.yaml` 或 `acu/constitution.md` 已存在：进入**更新模式**。先完整展示现有内容与建议差异；未经用户确认不得覆盖、清空或重写任何已有内容。

### 2. 向用户确认项目事实与约定

先列出探测到的事实，再逐项请用户确认或修正。给每个问题附上基于仓库事实的推荐答案，等待回答后再写文件：

- 项目名称、一句话摘要、文档与交流语言（默认 `zh-CN`）。
- 语言、技术栈与包管理器。
- 检查命令：测试、类型检查、lint、构建。确实不存在的项保持未配置，不写入空字符串或猜测的命令。
- 项目约定：文档语言、代码风格、提交规则、目录边界、测试要求、依赖策略、安全与隐私要求，以及用户指定的其他长期原则。
- 若用户回答与仓库事实冲突，复述冲突并请用户裁决，不要自行选一个。

### 3. 展示候选产物并等待确认

- 按 `references/config-template.md` 生成完整的候选 `acu/config.yaml`，按 `references/constitution-template.md` 整理 `acu/constitution.md` 的候选内容或改动点。
- 在对话中展示候选 YAML、原则改动摘要、将写入的路径，明确询问是否写入。
- 只有用户明确确认后才写文件。更新模式只改用户确认的字段和章节；未提及的配置、原则以及所有规范、变更、归档内容保持原样。

### 4. 写入、校验并如实报告

- 写入 `acu/config.yaml`，结构必须满足：合法 YAML 顶层映射；`version` 为整数 `1`；`language` 为非空字符串；`project.name` 与 `project.summary` 为非空字符串；`checks` 可选，仅含非空字符串的 `test`、`typecheck`、`lint`、`build`；`conventions` 可选，为字符串数组。
- 写入 `acu/constitution.md`，使用中文写出经用户确认的项目原则。
- 只创建或更新上述两个文件（必要时创建 `acu/` 目录）。不生成示例应用、业务源码、依赖、构建脚本或任何业务脚手架，不改业务代码和锁文件。
- 校验：先尝试 `acu validate`；不可用时用 `npx --yes ai-coding-universe validate`。若 CLI 仍不可用，按上面的规则手工检查全部在场所写内容，并明确告诉用户“未运行 acu validate”。出现错误时修正并重跑，直到通过或明确报告剩余问题。
- 未配置的检查项在后续阶段只能如实标注为“未配置”，不得伪造结果。

## 产物

- `acu/config.yaml`：字段、合法值与完整示例见 `references/config-template.md`。
- `acu/constitution.md`：中文项目原则，模板与取舍提示见 `references/constitution-template.md`。

## 阶段闸门摘要

完成写入与校验后，向用户展示以下摘要并等待用户确认，不要调用下一个技能：

- 完成了什么：创建或更新了哪些文件，是否执行了 `git init` 及结果，是否运行了 `acu validate`。
- 关键决定：语言、技术栈、包管理器、检查命令与重要约定；哪些检查项未配置。
- 待确认事项：未回答的问题、未采纳的建议、剩余警告。
- 下一阶段建议：`/acu-discuss`（提出一个需求，开始需求讨论）；由用户确认后自行调用。
