# 变更提案：bootstrap-acu-workflow

- 变更 ID：bootstrap-acu-workflow
- 规模：大
- 适用流程：需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交
- 跳过阶段：无
- 原型：无（原型是可选阶段，本次不需要）
- 基线提交：无（当前目录尚未初始化 Git）

## 背景与问题

AI 编程的价值不只取决于模型能力，也取决于工作流：需求有没有问清楚、规范能不能验证、任务能不能落地、代码有没有经过审核。Matt Pocock 的 Skills 提供了需求拷问、领域建模、TDD 与两轴审核等工程纪律；OpenSpec 提供了主规格、变更提案、规范增量与归档；Spec-Kit 提供了项目原则、规格、计划与任务链路。但这些方案分散在不同工具和格式中，没有一个中文优先、遵循开放 Agent Skills 标准、能跨多个 Agent 平台安装和使用的完整工作流。

## 变更目标

构建 **AI Coding Universe（ACU）0.1.0**：一套中文优先的 Agent Skills 工作流技能包，配一个轻量的 `acu` CLI，把“初始化 → 需求讨论 → 规范设计 → 验证原型 → 任务清单 → 实现 → 审核 → 提交 → 推送”变成可安装、可验证、可跨平台使用的完整流程。

## 预期结果与验收要点

1. 用户可以在项目里运行 `npx ai-coding-universe init` 完成安装，看到十个 `/acu-*` 入口技能；在 Agent 中输入 `/acu-init` 可以完成项目配置与项目原则。
2. 任一入口技能的说明、模板与产出文档都是中文；技能名称和格式标识保持英文 kebab-case。
3. 一次变更的产物完整落在 `acu/changes/<change-id>/`：提案、规范增量、设计、任务清单、审核报告；主规格位于 `acu/specs/<capability>/spec.md`；归档位于 `acu/archive/<change-id>/`。
4. `/acu-spec` 产出的每条需求都有稳定编号与至少一条可验证的验收场景；任务与需求互相可追溯，任务依赖无环。
5. `/acu-review` 同时覆盖规范、质量与自动检查，阻塞项未清零时不能进入 `/acu-commit`。
6. `/acu-commit` 能把规范增量合入主规格、归档变更，并在用户确认后产生本地 Git 提交；`/acu-push` 独立运行，绝不 force push、绝不创建 PR/MR。
7. `acu validate`、`acu status`、`acu archive` 等确定性操作可被执行且行为可测试；CLI 无第三方运行时依赖，支持 Node.js 20+。
8. 至少提供中文 README、VitePress 文档站、跨平台安装指南、完整示例走查与 GitHub Actions CI；许可证为 MIT 并致谢灵感来源。
9. 首版不包含 `/acu-mvp`、`/acu-pr`、外部 issue tracker 集成、平台专属插件包、服务器/Web UI、自动模式、英文文档。

## 范围

### 包含

- 10 个入口技能的 `SKILL.md` 与必要的参考文档
- 共享的规范、模板与术语约定
- TypeScript / Node.js 的 `acu` CLI：安装、初始化、更新、校验、状态、归档
- CLI 单元测试、技能格式校验、安装与归档的集成测试
- 中文 README、VitePress 文档站、GitHub Pages 部署配置
- GitHub Actions CI 与 npm 发布所需的包配置
- MIT LICENSE 与致谢章节

### 不包含

- `/acu-mvp`、`/acu-pr`、独立的 `/acu-archive`
- 外部 issue tracker（GitHub Issues、Linear 等）的读写
- 各平台专属插件包（Claude Code 插件、Codex 插件等）
- 服务器、Web UI、自动模式、英文文档

## 约束

- 独立实现，不依赖、不 fork OpenSpec、Spec-Kit 或 Matt Skills。
- 以开放 Agent Skills 标准为源格式：`skills/acu-<name>/SKILL.md`。
- 中文优先；只有技能名、文件名、YAML 字段名、代码标识保持英文。
- 默认阶段闸门：用户确认才能进入下一阶段；入口技能必须由用户显式调用（在平台支持下）。
- 默认按变更大小裁剪流程；任何阶段跳过必须得到用户明确同意并记录在提案。
- 作者已完成 `grill-with-docs` 需求讨论并确认了共同理解，术语见仓库根目录 `GLOSSARY.md`。
