# /acu-init 初始化

> 入口技能 `acu-init`，**仅由用户显式调用**。技能文件：`skills/acu-init/SKILL.md`。

## 用途

从仓库事实出发，确认项目名称、技术栈、检查命令与项目约定，生成或更新 `acu/config.yaml`、`acu/constitution.md` 与 `acu/agents/` 约定层，补齐 `acu/changes/`、`acu/archive/` 目录骨架（不创建 `acu/specs/`），并维护 `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）里的 ACU 受管区块。ACU 的状态、约定与领域文档都在 `acu/` 内，不改其它工作流使用的 `docs/agents/`、根 `GLOSSARY.md` 或 `docs/adr/`。它只建立或修订 ACU 的项目上下文，不写业务功能、不搭脚手架、不替用户推进到下一阶段。

## 前置条件

- 已按[安装指南](../../guide/installation.md)安装技能。
- 在项目根目录的 Agent 中显式输入 `/acu-init`。
- 已有 `acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 时进入更新模式：先展示现状与差异，只应用你确认的修改。入口文件里已有 ACU 受管区块（例如来自 `acu init`）时原位刷新，不会重复追加。

## 典型输入

- 仓库事实（只读）：`package.json` 与 scripts、锁文件、`pyproject.toml`、`Cargo.toml`、测试 / 类型检查 / lint / 构建配置、CI 配置、`acu/GLOSSARY.md`、`acu/adr/`、`AGENTS.md`、`CLAUDE.md`、README、Git 状态。
- 你的回答或修正：项目名称与一句话摘要、文档语言（默认 `zh-CN`）、技术栈与包管理器、检查命令与项目约定。
- 不是 Git 仓库时，你是否同意运行 `git init`（明确同意才会执行）。

## 典型输出

- `acu/config.yaml`：合法 YAML，含 `version: 1`、`language`、`project.name`、`project.summary`，可选的 `checks.test` / `typecheck` / `lint` / `build` 与 `conventions` 字符串数组；只登记当前经确认的现有命令，没有的检查项省略对应键、不写空字符串、不编造。检查配置是当前配置事实，后续阶段每次从真实项目重新读取；已有并经确认的检查命令仍按原规则逐项记录。
- `acu/constitution.md`：中文项目原则，只记录长期适用的原则与约定；不把当前没有 `package.json`、没有脚本或检查尚未配置等会随实现变化的事实写进去。
- `acu/agents/work-items.md`：工作项约定——工作项是 `acu/changes/<change-id>/` 的变更，状态由 `acu status` 推断，怎样查看与推进。
- `acu/agents/domain.md`：`acu/GLOSSARY.md` 与 `acu/adr/` 的读取规则。
- `AGENTS.md` 中的 ACU 受管区块 `<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->`：导航到 `acu/`、`acu/agents/` 与入口技能，并规定先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口、`node_modules/.bin/acu`），只有本地入口不存在时才回退 npx；已有 `CLAUDE.md` 时也写同一区块。已有区块时原位刷新，不重复追加。
- `acu/changes/`、`acu/archive/` 目录骨架（空目录用 `.gitkeep` 保留）；不创建遗留的 `acu/specs/`。
- 不创建 `acu/GLOSSARY.md` 与 `acu/adr/`；不写 `docs/agents/`、不写 `## Agent skills` 区块、不生成 `triage-labels.md` 或任何 triage 标签表。
- 写入前会展示候选内容并等待你确认；写入后先解析本地 CLI 并运行 `acu validate`，只有本地入口不存在时才回退 `npx --yes ai-coding-universe validate`，仍不可用则如实说明“未运行 acu validate”。
- 不生成业务源码、依赖、构建脚本或业务脚手架；不修改规范、变更或归档。

## 流程要点

1. 先读仓库事实，归纳语言、技术栈、包管理器、已有检查入口、目录约定与 ACU 目录现状。
2. 向用户确认事实与约定；给每个问题附基于仓库事实的推荐答案；与事实冲突时请用户裁决。当前是否已有包清单、脚本或检查命令只作为当前配置事实展示，不写成长期结论。
3. 展示候选 YAML、原则摘要、`acu/agents/` 文档、ACU 受管区块与写入路径，明确询问是否写入；只有明确确认后才写。
4. 更新模式只改用户确认的字段和章节，保留未提及的内容与全部规范、变更、归档。

## 下一步

确认并完成校验后，有新需求时建议你显式调用 `/acu-discuss` 讨论并创建变更提案；已有异常日志、报错或现象描述时，可直接显式调用 `/acu-bugfix` 定位并修复缺陷。
